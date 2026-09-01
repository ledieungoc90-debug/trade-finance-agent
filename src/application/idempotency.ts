import { closeSync, mkdirSync, openSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export interface IdempotencyStore {
  claim(key: string): boolean;
  release(key: string): void;
}

export class FileIdempotencyStore implements IdempotencyStore {
  constructor(private readonly directory: string) {
    mkdirSync(directory, { recursive: true });
  }

  private claimPath(key: string): string {
    if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(key)) {
      throw new Error("invalid idempotency key");
    }
    return join(this.directory, `${key}.claimed`);
  }

  claim(key: string): boolean {
    try {
      const descriptor = openSync(this.claimPath(key), "wx");
      closeSync(descriptor);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw error;
    }
  }

  release(key: string): void {
    try {
      unlinkSync(this.claimPath(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}
