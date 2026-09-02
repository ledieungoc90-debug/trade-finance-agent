import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";

export interface IdempotencyStore {
  claim(key: string): boolean;
  complete(key: string): void;
  release(key: string): void;
}

export class FileIdempotencyStore implements IdempotencyStore {
  private static readonly activeClaims = new Set<string>();
  private readonly directory: string;

  constructor(
    directory: string,
    private readonly leaseMs = 5 * 60 * 1000
  ) {
    this.directory = resolve(directory);
    mkdirSync(this.directory, { recursive: true });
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
      FileIdempotencyStore.activeClaims.add(path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        if (FileIdempotencyStore.activeClaims.has(path)) return false;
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
    const path = this.claimPath(key);
    writeFileSync(
      path,
      JSON.stringify({ state: "completed", completedAt: Date.now() })
    );
    FileIdempotencyStore.activeClaims.delete(path);
  }

  release(key: string): void {
    const path = this.claimPath(key);
    try {
      unlinkSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    } finally {
      FileIdempotencyStore.activeClaims.delete(path);
    }
  }
}
