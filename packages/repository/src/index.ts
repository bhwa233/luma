import { openDB, type DBSchema } from "idb";
import type { Resource, Repository, Mutation, Change } from "@luma/contracts";
interface Schema extends DBSchema {
  resources: { key: string; value: Resource };
  outbox: { key: number; value: Mutation };
  cellHeads: { key: string[]; value: string };
}
export class LocalRepository implements Repository {
  private clientId = crypto.randomUUID();
  private db = openDB<Schema>("luma", 1, {
    upgrade(db) {
      db.createObjectStore("resources", { keyPath: "id" });
      db.createObjectStore("outbox", { autoIncrement: true });
      db.createObjectStore("cellHeads");
    },
  });
  async load(seed: Resource[]) {
    const tx = (await this.db).transaction("resources", "readwrite");
    const items = await tx.store.getAll();
    if (!items.length) for (const item of seed) await tx.store.add(item);
    await tx.done;
    return items.length
      ? items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      : seed;
  }
  async commit(next: Resource, change: Change) {
    const tx = (await this.db).transaction(
      ["resources", "outbox", "cellHeads"],
      "readwrite",
    );
    const store = tx.objectStore("resources");
    const current = await store.get(next.id);
    if ((current?.revision ?? -1) !== next.revision - 1) {
      await tx.done;
      throw new Error("此内容已在其他窗口修改，请复制未保存的内容后刷新");
    }
    const mutationId = crypto.randomUUID();
    async function track(fieldId: string, recordId: string) {
      const key = [next.id, recordId, fieldId];
      const heads = tx.objectStore("cellHeads");
      const parent = await heads.get(key);

      await heads.put(mutationId, key);
      return parent ? [parent] : [];
    }
    if (change.op === "cell")
      change = {
        ...change,
        causalParents: await track(change.fieldId, change.recordId),
      };
    if (change.op === "field") {
      const fieldId = change.after.id;
      change = {
        ...change,
        edits: await Promise.all(
          change.edits.map(async (edit) => ({
            ...edit,
            causalParents: await track(fieldId, edit.recordId),
          })),
        ),
      };
    }
    await tx.objectStore("outbox").add({
      workspaceId: "personal",
      actorId: "owner",
      clientId: this.clientId,
      mutationId,
      source: "web",
      resourceId: next.id,
      baseRevision: next.revision - 1,
      occurredAt: new Date().toISOString(),
      schemaVersion: 1,
      change,
    });
    await store.put(next);
    await tx.done;
  }
}
