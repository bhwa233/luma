import {
  isMapId,
  HOME_BOARD_ID,
  validHome,
  container,
  noteMeta,
  type NoteMetadata,
} from "@luma/contracts";
import {
  isNoteEdit,
  validateResources,
  assertConstraints,
  digest,
  entry,
  clean,
  replay,
  type Entry,
  type Annotation,
} from "@luma/contracts";
import { assetHash, assetLimit, partLength } from "@luma/contracts";
import { readBackup, type Backup, type Asset } from "./backup";
export * from "./backup";
import { databaseVersion } from "./schema";
import { openDB, type DBSchema } from "idb";
import type { Resource, Repository, Mutation, Change } from "@luma/contracts";
export type DirectoryItem = Pick<
  Resource,
  "id" | "kind" | "title" | "parent" | "order" | "favorite"
> & { noteMetadata?: NoteMetadata; icon?: string };

// A rebuildable projection. Keep document bodies, rows and record details out.
function project(
  store: {
    put(item: DirectoryItem): Promise<unknown>;
    delete(key: string): Promise<unknown>;
  },
  resource: Resource,
) {
  const { id, kind, title, parent, order, favorite } = resource;
  if (
    isMapId(id) ||
    id === HOME_BOARD_ID ||
    resource.deleted ||
    (resource.kind === "note" && resource.collection) ||
    resource.detailOf
  )
    return store.delete(id);
  return store.put({
    id,
    kind,
    title,
    parent,
    order,
    favorite,
    ...(resource.kind !== "shortcut" && resource.pageStyle?.icon ? {icon:resource.pageStyle.icon} : {}),
    ...(kind === "note" && Object.keys(noteMeta(resource)).length
      ? { noteMetadata: noteMeta(resource) }
      : {}),
  });
}
export type TemplatePage = Extract<Resource, { kind: "note" | "table" }>;
interface Schema extends DBSchema {
  templates: { key: string; value: TemplatePage; indexes: { title: string } };
  directory: { key: string; value: DirectoryItem };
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

  private db: ReturnType<typeof openDB<Schema>>;
  constructor(
    readonly name = "luma",
    private epoch = "",
    blocked?: () => void,
  ) {
    this.db = openDB<Schema>(name, databaseVersion, {
      blocked,
      blocking: () => {
        void this.close();
      },
      upgrade(db, old, _next, transaction) {
        if (old < 5)
          db.createObjectStore("templates", { keyPath: "id" }).createIndex(
            "title",
            "title",
            { unique: true },
          );
        if (old >= 6) return;
        const directory =
          old >= 4
            ? transaction.objectStore("directory")
            : db.createObjectStore("directory", { keyPath: "id" });
        if (old > 0) {
          // Keep the upgrade transaction alive while backfilling one resource at a time.
          const backfill = async () => {
            let cursor = await transaction
              .objectStore("resources")
              .openCursor();
            while (cursor) {
              await project(directory, cursor.value);
              cursor = await cursor.continue();
            }
          };
          void backfill().catch(() => {
            try {
              transaction.abort();
            } catch {}
          });
        }
        if (old >= 4) return;
        if (old < 3) db.createObjectStore("assets", { keyPath: "id" });
        if (old >= 2) return;
        db.createObjectStore("history", {
          keyPath: ["resourceId", "revision"],
        });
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
  }
  // Templates belong to this device and workspace. Instantiated pages use normal commits.
  async templates() {
    return (await this.db).getAllFromIndex("templates", "title");
  }
  async addTemplate(page: TemplatePage) {
    await (await this.db).add("templates", page);
  }
  async renameTemplate(id: string, title: string) {
    const tx = (await this.db).transaction("templates", "readwrite");
    const page = await tx.store.get(id);
    if (!page || page.deleted) throw Error("模板已删除");
    await Promise.all([
      tx.store.put({ ...page, title, revision: page.revision + 1 }),
      tx.done,
    ]);
  }
  async trashTemplate(id: string, revision: number, deleted: boolean) {
    const tx = (await this.db).transaction("templates", "readwrite");
    const page = await tx.store.get(id);
    if (!page || page.revision !== revision || !!page.deleted === deleted)
      throw Error("资源不可用");
    await Promise.all([
      tx.store.put({ ...page, deleted, revision: revision + 1 }),
      tx.done,
    ]);
  }
  async close() {
    (await this.db).close();
  }
  // A fast-start editor can write while this read is pending. Do not change
  // its epoch or seed a workspace that was replaced by another tab.
  async loadRemaining() {
    const tx = (await this.db).transaction(["resources", "control"]);
    const [items, epoch] = await Promise.all([
      tx.objectStore("resources").getAll(),
      tx.objectStore("control").get("epoch"),
    ]);
    if ((epoch ?? "") !== this.epoch)
      throw new RevisionConflict("工作区已变化，请先刷新后再恢复");
    return items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }
  async load(initial: Resource[] | (() => Resource[])) {
    const tx = (await this.db).transaction(
      ["resources", "directory", "history", "control"],
      "readwrite",
    );
    this.epoch = (await tx.objectStore("control").get("epoch")) ?? "";
    const store = tx.objectStore("resources");
    const items = await store.getAll();
    const seed = items.length
      ? []
      : typeof initial === "function"
        ? initial()
        : initial;
    if (seed.length) {
      for (const item of seed) {
        await store.add(item);
        await project(tx.objectStore("directory"), item);
      }
      await tx
        .objectStore("control")
        .put(
          digest([...seed].sort((a, b) => (a.id < b.id ? -1 : 1))),
          "sample",
        );
    }
    const log = tx.objectStore("history");
    // Enqueue independent lookups together instead of waiting a round trip per resource.
    await Promise.all(
      (items.length ? items : seed).map(async (item) => {
        if (!(await log.count([item.id, item.revision])))
          await log.add(entry(item));
      }),
    );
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
    expectedTargets?: Map<string, Resource>,
    relatedLabel = "自动化",
    imported?: Asset[],
  ) {
    if (![next, ...related].every(validHome)) throw Error("默认首页必须保留");
    next = clean(next);
    for (const t of [next, ...related])
      if (t.kind === "table") assertConstraints(t);
    const tx = (await this.db).transaction(
      [
        "resources",
        "directory",
        "outbox",
        "cellHeads",
        "history",
        "control",
        ...(imported ? ["assets" as const] : []),
      ],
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
      if (imported) {
        if (next.parent) {
          const folder = await store.get(next.parent);
          if (!container(folder) || folder.deleted) throw Error("资源不可用");
        }
        for (const a of imported) await tx.objectStore("assets").put(a);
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
      const mutation: Mutation = {
        workspaceId: "personal",
        actorId: "owner",
        clientId: this.clientId,
        mutationId,
        source:
          imported || (change.op === "document" && change.imported)
            ? "import"
            : "web",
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
      if (
        !current ||
        current.title !== next.title ||
        current.order !== next.order ||
        current.kind !== next.kind ||
        current.parent !== next.parent ||
        current.favorite !== next.favorite ||
        current.deleted !== next.deleted ||
        !!current.detailOf !== !!next.detailOf ||
        (next.kind === "note" &&
          digest(noteMeta(current)) !== digest(noteMeta(next)))
      )
        await project(tx.objectStore("directory"), next);
      for (const child of related) {
        const prior = expectedTargets?.get(child.id);
        const head = prior
          ? await logs.get([prior.id, prior.revision])
          : undefined;
        if (
          prior &&
          (!head ||
            head.afterHash !== digest(prior) ||
            (await store.get(child.id))?.revision !== prior.revision ||
            child.revision !== prior.revision + 1)
        )
          throw new RevisionConflict("工作区已变化，请先刷新后再恢复");
        const op: Mutation = {
          ...mutation,
          resourceId: child.id,
          baseRevision: prior?.revision ?? -1,
          mutationId: crypto.randomUUID(),
          change: prior
            ? { op: "command", label: relatedLabel }
            : { op: "create", initial: child },
        };
        const childEvent = entry(child, prior, head, op);
        if (op.change.op === "command") op.change.delta = childEvent.delta;
        if (prior) await store.put(child);
        else await store.add(child);
        await project(tx.objectStore("directory"), child);
        await logs.add(childEvent);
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
  async noteEditTimes(notes: Pick<Resource, "id" | "revision">[]) {
    const log = (await this.db).transaction("history").store;
    const times = new Map<string, number>();
    await Promise.all(
      notes.map(async ({ id, revision }) => {
        const range = IDBKeyRange.bound([id, 0], [id, revision]);
        let cursor = await log.openCursor(range, "prev");
        while (cursor && !isNoteEdit(cursor.value))
          cursor = await cursor.continue();
        times.set(id, cursor?.value.createdAt ?? 0);
      }),
    );
    return times;
  }
  async libraryTimes(items: Resource[], flag?: "favorite" | "deleted") {
    const log = (await this.db).transaction("history").store;
    return new Map(
      await Promise.all(
        items.map(async (r) => {
          const range = IDBKeyRange.bound([r.id, 0], [r.id, r.revision]);
          const first = await log.openCursor(range);
          let head = await log.openCursor(range, "prev");
          const edited = head?.value.createdAt ?? 0;
          if (flag && r[flag]) {
            while (
              head &&
              head.value.revision !== first?.value.revision &&
              !(head.value.delta && flag in head.value.delta)
            )
              head = await head.continue();
          }
          return [
            r.id,
            {
              created: first?.value.createdAt ?? 0,
              edited,
              marked: head?.value.createdAt ?? 0,
            },
          ] as const;
        }),
      ),
    );
  }
  async editTimes(items: Resource[]) {
    const log = (await this.db).transaction("history").store;
    const times = await Promise.all(
      items.map(async ({ id, revision }) => {
        const latest = await log.get([id, revision]);
        return [id, latest?.createdAt ?? 0] as const;
      }),
    );
    return new Map(times);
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
  async assetIds() {
    return (await this.db).getAllKeys("assets");
  }
  private assetWrites = 0;
  get writingAssets() {
    return this.assetWrites > 0;
  }
  async putAsset(file: File, expectedId?: string) {
    this.assetWrites++;
    try {
      return await this.storeAsset(file, expectedId);
    } finally {
      this.assetWrites--;
    }
  }
  private async storeAsset(file: File, expectedId?: string) {
    if (file.size > assetLimit) throw Error("单个附件不能超过 200 MB");
    const chunks: string[] = [];
    const step = (partLength * 3) / 4;
    for (let offset = 0; offset < file.size; offset += step)
      chunks.push(
        await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onerror = () => reject(r.error);
          r.onload = () => resolve(String(r.result).split(",")[1]);
          r.readAsDataURL(file.slice(offset, offset + step));
        }),
      );
    const data = chunks.join("");
    const asset = {
      id: assetHash(data),
      createdAt: Date.now(),
      data,
      type: file.type,
      name: file.name,
    };
    if (expectedId && expectedId !== asset.id) {
      const url =
        "data:" + (file.type || "application/octet-stream") + ";base64," + data;
      if (digest(url) !== expectedId) throw Error("附件校验失败");
      asset.data = url;
      asset.id = expectedId;
    }
    await (await this.db).put("assets", asset);
    return asset;
  }
  async asset(id: string) {
    return (await this.db).get("assets", id);
  }
  // Check and create in one transaction so simultaneous tabs share one baseline.
  async ensureHome(initial: Resource) {
    if (
      initial.id !== HOME_BOARD_ID ||
      !validHome(initial) ||
      initial.revision !== 0
    )
      throw Error("默认首页格式不正确");
    const tx = (await this.db).transaction(
      ["resources", "control", "history", "outbox"],
      "readwrite",
    );
    const store = tx.objectStore("resources"),
      control = tx.objectStore("control");
    if (((await control.get("epoch")) ?? "") !== this.epoch)
      throw new RevisionConflict("工作区已变化，请刷新");
    const existing = await store.get(HOME_BOARD_ID);
    if (existing && !validHome(existing)) throw Error("默认首页资源冲突");
    if (existing) return existing;
    const next = clean(initial);
    const synced = !!(await control.get("since"));
    const pristine =
      !synced && (await control.get("sample")) === digest(await store.getAll());
    const op: Mutation = {
      workspaceId: "personal",
      actorId: "owner",
      clientId: this.clientId,
      mutationId: crypto.randomUUID(),
      source: "web",
      resourceId: next.id,
      baseRevision: -1,
      occurredAt: new Date().toISOString(),
      schemaVersion: 1,
      change: { op: "create", initial: next },
    };
    await store.add(next);
    await tx.objectStore("history").add(entry(next, undefined, undefined, op));
    if (synced) await tx.objectStore("outbox").add(op);
    if (pristine) await control.put(digest(await store.getAll()), "sample");
    await tx.done;
    return next;
  }
  async hasLocalContent() {
    const db = await this.db;
    return (
      (await db.get("control", "sample")) !==
        digest(await db.getAll("resources")) ||
      !!(await db.count("assets")) ||
      !!(await db.count("annotations")) ||
      !!(await db.count("outbox"))
    );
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
          change:
            m.change.op === "cell"
              ? m.change
              : event.delta &&
                  "workflowRuns" in event.delta &&
                  !(m.change.op === "command" && m.change.restoredFrom)
                ? { op: "command" as const, label: "自动化" }
                : undefined,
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
        "directory",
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
        await project(tx.objectStore("directory"), item);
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

  async snapshots() {
    return (await this.db).getAllKeys(
      "control",
      IDBKeyRange.bound("snapshot:", "snapshot:\uffff"),
    );
  }
  async snapshot(key: string, remove = false) {
    if (!/^snapshot:\d+$/.test(key)) throw Error("备份不存在");
    const db = await this.db;
    if (remove) {
      await db.delete("control", key);
      return "";
    }
    const raw = await db.get("control", key);
    if (!raw) throw Error("备份不存在");
    return raw;
  }
  async capture(interval = 0) {
    const now = Date.now();
    const due = (keys: string[]) =>
      !interval || now - Number(keys.at(-1)?.slice(9) ?? 0) >= interval;
    if (!due(await this.snapshots())) return;
    const raw = await this.backup();
    readBackup(raw);
    const tx = (await this.db).transaction("control", "readwrite");
    const keys = await tx.store.getAllKeys(
      IDBKeyRange.bound("snapshot:", "snapshot:\uffff"),
    );
    if (due(keys) && ((await tx.store.get("epoch")) ?? "") === this.epoch) {
      await tx.store.put(raw, "snapshot:" + now);
      for (const old of keys.slice(0, -4)) await tx.store.delete(old);
    }
    await tx.done;
  }
  async repairAsset(asset: Asset) {
    if (
      (asset.data.startsWith("data:")
        ? digest(asset.data)
        : assetHash(asset.data)) !== asset.id
    )
      throw Error("附件校验失败");
    await (await this.db).put("assets", asset);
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
        "directory",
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
        "directory",
        "history",
        "annotations",
        "assets",
        "cellHeads",
        "outbox",
      ] as const)
        await tx.objectStore(name).clear();
      for (const asset of backup.assets)
        await tx.objectStore("assets").add(asset);
      for (const r of backup.resources) {
        await store.add(r);
        await project(tx.objectStore("directory"), r);
      }
      for (const e of backup.history) await tx.objectStore("history").add(e);
      for (const a of backup.annotations)
        await tx.objectStore("annotations").add(a);
      for (const [k, v] of backup.heads)
        await tx.objectStore("cellHeads").add(v, k);
      await tx.objectStore("control").put(crypto.randomUUID(), "epoch");
      await tx.objectStore("control").put(String(seq), "since");
      await tx.objectStore("control").delete("marks");
      await tx.objectStore("control").delete("sample");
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
