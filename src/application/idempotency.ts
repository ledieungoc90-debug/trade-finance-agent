import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

export interface IdempotencyStore {
  claim(key: string): boolean;
  complete(key: string): void;
  release(key: string): void;
}

export class FileIdempotencyStore implements IdempotencyStore {
  constructor(
    private readonly directory: string,
    private readonly leaseMs = 5 * 60 * 1000
  ) {
    mkdirSync(directory, { recursive: true });
  }

  private claimPath(key: string): string {
    if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(key)) {
      throw new Error("invalid idempotency key");
    }
    const digest = createHash("sha256").update(key).digest("hex");
    return join(this.directory, `${digest}.claimed`);
  }

  claim(key: string): boolean {
    const path = this.claimPath(key);
    try {
      const descriptor = openSync(path, "wx");
      writeFileSync(
        descriptor,
        JSON.stringify({ state: "claimed", claimedAt: Date.now() })
      );
      closeSync(descriptor);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        const state = JSON.parse(readFileSync(path, "utf8")) as {
          state: "claimed" | "completed";
          claimedAt?: number;
        };
        if (state.state === "completed") return false;
        if (
          typeof state.claimedAt === "number" &&
          Date.now() - state.claimedAt >= this.leaseMs
        ) {
          unlinkSync(path);
          return this.claim(key);
        }
        return false;
      }
      throw error;
    }
  }

  complete(key: string): void {
    writeFileSync(
      this.claimPath(key),
      JSON.stringify({ state: "completed", completedAt: Date.now() })
    );
  }

  release(key: string): void {
    try {
      unlinkSync(this.claimPath(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}
