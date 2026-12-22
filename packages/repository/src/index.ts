import {
  validateResources,
  digest,
  entry,
  clean,
  replay,
  type Entry,
  type Annotation,
} from "@luma/contracts";
import { readBackup, type Backup, type Asset } from "./backup";
export * from "./backup";
import { openDB, type DBSchema } from "idb";
import type { Resource, Repository, Mutation, Change } from "@luma/contracts";
interface Schema extends DBSchema {
  assets: { key: string; value: Asset };
  history: { key: [string, number]; value: Entry };
  annotations: { key: string; value: Annotation };
  control: { key: string; value: string };
  resources: { key: string; value: Resource };
  outbox: { key: number; value: Mutation };
  cellHeads: { key: string[]; value: string };
}
export class RevisionConflict extends Error {}
export class LocalRepository implements Repository {
  private clientId = crypto.randomUUID();
  private epoch = "";
  private db = openDB<Schema>("luma", 3, {
    upgrade(db, old, _next, transaction) {
      db.createObjectStore("assets", { keyPath: "id" });
      if (old >= 2) return;
      db.createObjectStore("history", { keyPath: ["resourceId", "revision"] });
      db.createObjectStore("annotations", { keyPath: "id" });
      db.createObjectStore("control");
      if (old === 1) {
        // v1 saved edits into resources but its local audit entries have no
        // replayable hash chain. Keep them intact, outside the sync queue.
        transaction.objectStore("outbox").name = "legacyOperations";
        db.createObjectStore("outbox", { autoIncrement: true });
        return;
      }
      db.createObjectStore("resources", { keyPath: "id" });
      db.createObjectStore("outbox", { autoIncrement: true });
      db.createObjectStore("cellHeads");
    },
  });
  async load(seed: Resource[]) {
    const tx = (await this.db).transaction(
      ["resources", "history", "control"],
      "readwrite",
    );
    this.epoch = (await tx.objectStore("control").get("epoch")) ?? "";
    const store = tx.objectStore("resources");
    const items = await store.getAll();
    if (!items.length) for (const item of seed) await store.add(item);
    const log = tx.objectStore("history");
    for (const item of items.length ? items : seed)
      if (!(await log.count([item.id, item.revision])))
        await log.add(entry(item));
    await tx.done;
    return items.length
      ? items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      : seed;
  }
  async commit(
    next: Resource,
    change: Change,
    related: Resource[] = [],
    expected?: Resource,
  ) {
    next = clean(next);
    const tx = (await this.db).transaction(
      ["resources", "outbox", "cellHeads", "history", "control"],
      "readwrite",
    );
    const store = tx.objectStore("resources");
    const current = await store.get(next.id);
    if (
      ((await tx.objectStore("control").get("epoch")) ?? "") !== this.epoch ||
      (current?.revision ?? -1) !== next.revision - 1
    ) {
      await tx.done;
      throw new RevisionConflict(
        "此内容已在其他窗口修改，请复制未保存的内容后刷新",
      );
    }
    try {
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
      const mutation: Mutation = {
        workspaceId: "personal",
        actorId: "owner",
        clientId: this.clientId,
        mutationId,
        source: change.op === "document" && change.imported ? "import" : "web",
        resourceId: next.id,
        baseRevision: next.revision - 1,
        occurredAt: new Date().toISOString(),
        schemaVersion: 1,
        change,
      };
      const logs = tx.objectStore("history");
      const head = current
        ? await logs.get([current.id, current.revision])
        : undefined;
      if (current && !head) throw Error("缺少历史版本，请先检查备份");
      // Consecutive optimistic edits can catch up to another tab's revision number.
      if (expected && head?.afterHash !== digest(expected))
        throw new RevisionConflict(
          "此内容已在其他窗口修改，请复制未保存的内容后刷新",
        );
      const event = entry(next, current, head, mutation);
      if (change.op === "command")
        mutation.change = { ...change, delta: event.delta };
      await logs.add(event);
      await tx.objectStore("outbox").add(mutation);
      await store.put(next);
      for (const child of related) {
        const op: Mutation = {
          ...mutation,
          resourceId: child.id,
          baseRevision: -1,
          mutationId: crypto.randomUUID(),
          change: { op: "create", initial: child },
        };
        await store.add(child);
        await logs.add(entry(child, undefined, undefined, op));
        await tx.objectStore("outbox").add(op);
      }
      await tx.done;
    } catch (e) {
      try {
        tx.abort();
      } catch {}
      await tx.done.catch(() => {});
      throw e;
    }
  }
  async current(id: string) {
    return (await this.db).get("resources", id);
  }
  async history(id: string) {
    const tx = (await this.db).transaction(["history", "annotations"]);
    const log = await tx
      .objectStore("history")
      .getAll(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]));
    const marks = new Map(
      (await tx.objectStore("annotations").getAll()).map((a) => [a.id, a]),
    );
    replay(log, log.length - 1, true);
    return { log, marks };
  }
  async annotate(mark: Annotation) {
    const tx = (await this.db).transaction(
      ["annotations", "control"],
      "readwrite",
    );
    await tx.objectStore("annotations").put(mark);
    await tx.objectStore("control").put(crypto.randomUUID(), "marks");
    await tx.done;
    if (typeof window !== "undefined")
      window.dispatchEvent(new Event("luma-sync"));
  }
  async putAsset(file: File) {
    if (file.size > 20 * 1024 * 1024) throw Error("单个附件不能超过 20 MB");
    const data = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onerror = () => reject(r.error);
      r.onload = () => resolve(String(r.result).split(",")[1]);
      r.readAsDataURL(file);
    });
    const asset = { id: digest(data), data, type: file.type, name: file.name };
    await (await this.db).put("assets", asset);
    return asset;
  }
  async asset(id: string) {
    return (await this.db).get("assets", id);
  }
  async queue() {
    const tx = (await this.db).transaction([
      "outbox",
      "history",
      "control",
      "annotations",
      "assets",
    ]);
    const out = tx.objectStore("outbox");
    const keys = await out.getAllKeys(),
      mutations = await out.getAll();
    const events = await Promise.all(
      mutations.map(async (m) => {
        const event = await tx
          .objectStore("history")
          .get([m.resourceId, m.baseRevision + 1]);
        if (!event || event.id !== m.mutationId)
          throw Error("本地队列与历史不一致，请备份后检查");
        return {
          entry: event,
          change: m.change.op === "cell" ? m.change : undefined,
        };
      }),
    );
    const marks = await tx.objectStore("annotations").getAll();
    const control = tx.objectStore("control");
    const dirty = await control.get("marks");
    return {
      keys,
      events,
      marks: dirty ? marks : [],
      dirty,
      since: Number((await control.get("since")) ?? 0),
      assets: await tx.objectStore("assets").getAllKeys(),
    };
  }
  async receive(
    events: Entry[],
    marks: Annotation[],
    assets: Asset[],
    seq: number,
    queue: Awaited<ReturnType<LocalRepository["queue"]>>,
  ) {
    const tx = (await this.db).transaction(
      [
        "resources",
        "history",
        "control",
        "outbox",
        "annotations",
        "assets",
        "cellHeads",
      ],
      "readwrite",
    );
    try {
      const out = tx.objectStore("outbox"),
        log = tx.objectStore("history"),
        store = tx.objectStore("resources"),
        ctrl = tx.objectStore("control");
      if (
        ((await ctrl.get("epoch")) ?? "") !== this.epoch ||
        Number((await ctrl.get("since")) ?? 0) !== queue.since ||
        digest(await out.getAllKeys()) !== digest(queue.keys)
      )
        throw Error("本地有新编辑，稍后重试");
      const changed = new Map<string, Resource>();
      for (const e of events) {
        const id = e.resourceId;
        const existing = await log.get([id, e.revision]);
        if (existing?.hash === e.hash) continue;
        const prior = await log.getAll(
          IDBKeyRange.bound([id, 0], [id, Math.max(0, e.revision - 1)]),
        );
        if (e.revision === 0) prior.length = 0;
        const item = replay([...prior, e]);
        if (existing)
          await log.delete(
            IDBKeyRange.bound([id, e.revision], [id, Number.MAX_SAFE_INTEGER]),
          );
        await log.put(e);
        await store.put(item);
        changed.set(id, item);
      }
      if (changed.size) validateResources(await store.getAll());
      if ((await ctrl.get("marks")) === queue.dirty) {
        for (const a of marks) await tx.objectStore("annotations").put(a);
        await ctrl.delete("marks");
      }
      for (const a of assets) await tx.objectStore("assets").put(a);
      await out.clear();
      await ctrl.put(String(seq), "since");
      await tx.done;
      return [...changed.values()];
    } catch (e) {
      try {
        tx.abort();
      } catch {}
      await tx.done.catch(() => {});
      throw e;
    }
  }

  async backup() {
    const tx = (await this.db).transaction([
      "resources",
      "history",
      "annotations",
      "cellHeads",
      "assets",
    ]);
    const heads = tx.objectStore("cellHeads");
    const keys = await heads.getAllKeys();
    const values = await heads.getAll();
    const data = {
      assets: await tx.objectStore("assets").getAll(),
      format: "luma-1" as const,
      createdAt: new Date().toISOString(),
      resources: await tx.objectStore("resources").getAll(),
      history: await tx.objectStore("history").getAll(),
      annotations: await tx.objectStore("annotations").getAll(),
      heads: keys.map((k, i) => [k, values[i]] as [string[], string]),
    };
    return JSON.stringify({ ...data, checksum: digest(data) });
  }
  async restore(input: Backup, expected: Resource[], seq = 0) {
    const backup = readBackup(JSON.stringify(input));
    const db = await this.db;
    const tx = db.transaction(
      [
        "resources",
        "history",
        "annotations",
        "cellHeads",
        "outbox",
        "control",
        "assets",
      ],
      "readwrite",
    );
    const store = tx.objectStore("resources");
    const existing = await store.getAll();
    const ids = new Map(expected.map((r) => [r.id, r]));
    if (
      existing.length !== expected.length ||
      existing.some(
        (r) => !ids.has(r.id) || digest(r) !== digest(ids.get(r.id)),
      )
    )
      throw Error("工作区已变化，请先刷新后再恢复");
    try {
      for (const name of [
        "resources",
        "history",
        "annotations",
        "assets",
        "cellHeads",
        "outbox",
      ] as const)
        await tx.objectStore(name).clear();
      for (const asset of backup.assets)
        await tx.objectStore("assets").add(asset);
      for (const r of backup.resources) await store.add(r);
      for (const e of backup.history) await tx.objectStore("history").add(e);
      for (const a of backup.annotations)
        await tx.objectStore("annotations").add(a);
      for (const [k, v] of backup.heads)
        await tx.objectStore("cellHeads").add(v, k);
      await tx.objectStore("control").put(crypto.randomUUID(), "epoch");
      await tx.objectStore("control").put(String(seq), "since");
      await tx.objectStore("control").delete("marks");
      await tx.done;
    } catch (e) {
      try {
        tx.abort();
      } catch {}
      await tx.done.catch(() => {});
      throw e;
    }
  }
}
