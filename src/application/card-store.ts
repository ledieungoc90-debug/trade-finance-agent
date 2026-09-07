import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export class CardStore<T> {
  constructor(private readonly directory: string) { mkdirSync(directory, { recursive: true, mode: 0o700 }); }
  private path(id: string) {
    if (!/^[a-zA-Z0-9-]{1,100}$/.test(id)) throw new Error("invalid session");
    return join(this.directory, `${id}.json`);
  }
  get(id: string): T | undefined {
    const path = this.path(id);
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as T : undefined;
  }
  put(id: string, value: T) {
    const path = this.path(id);
    const temp = `${path}.${randomUUID()}.tmp`;
    writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
    renameSync(temp, path);
  }
  all(): Array<[string, T]> {
    return readdirSync(this.directory).filter(name => name.endsWith(".json")).map(name => {
      const id = name.slice(0, -5);
      return [id, this.get(id)!];
    });
  }
  prune(predicate: (value: T, id: string) => boolean): number {
    let removed = 0;
    for (const [id, value] of this.all()) {
      if (!predicate(value, id)) continue;
      unlinkSync(this.path(id));
      removed++;
    }
    return removed;
  }
}
