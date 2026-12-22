import { tr } from "./i18n";
import {
  type LocalRepository,
  type Backup,
  type Asset,
} from "@luma/repository";
import {
  type Entry,
  type Annotation,
  type Resource,
  digest,
  replay,
  entry,
} from "@luma/contracts";
export class CloudError extends Error {
  constructor(
    message: string,
    public status: number,
    public conflict?: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const res = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Luma": "1" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const json = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    conflict?: string;
  };
  if (!res.ok)
    throw new CloudError(
      json.error ??
        (json.conflict ? tr("修改冲突，已保留本地内容") : tr("云端连接失败")),
      res.status,
      json.conflict,
    );
  return json;
}
type Batch = {
  events: Entry[];
  seq: number;
  latest: number;
  marks: Annotation[];
  assets: string[];
};
async function pull(seq: number) {
  let b = await api<Batch>("pull?since=" + seq);
  const log = b.events;
  while (b.seq < b.latest) {
    b = await api<Batch>("pull?since=" + b.seq);
    log.push(...b.events);
  }
  return { ...b, events: log };
}
async function files(ids: string[]) {
  return Promise.all(
    ids.map(async (id) => {
      const asset = await api<Asset>("assets/" + id);
      if (digest(asset.data) !== id || asset.id !== id)
        throw Error(tr("附件校验失败"));
      return asset;
    }),
  );
}
async function upload(db: LocalRepository, ids: string[]) {
  for (const id of ids) await api("assets/" + id, "PUT", await db.asset(id));
}
export async function connect(
  db: LocalRepository,
  items: Resource[],
  replace = false,
) {
  const b = await pull(0);
  if (!b.latest) {
    const local = JSON.parse(await db.backup()) as Backup;
    const q = await db.queue();
    const assets = local.assets.map((a) => a.id);
    await upload(db, assets);
    const { seq } = await api<{ seq: number }>("push", "POST", {
      initialize: true,
      events: local.history.map((entry) => ({ entry })),
      marks: local.annotations,
      assets,
    });
    await db.receive(local.history, local.annotations, [], seq, q);
  } else if (!replace) return false;
  else {
    const data = await backupFromBatch(b);
    await db.restore(data, items, b.seq);
  }
  localStorage.setItem("cloud", "1");
  return true;
}
async function backupFromBatch(b: Batch, createdAt = new Date().toISOString()) {
  const logs = new Map<string, Entry[]>();
  for (const e of b.events) {
    const group = logs.get(e.resourceId) ?? [];
    group.push(e);
    logs.set(e.resourceId, group);
  }
  const data = {
    format: "luma-1" as const,
    createdAt,
    resources: [...logs.values()].map((log) =>
      replay(log, log.length - 1, true),
    ),
    history: [...logs.values()].flat(),
    heads: [],
    annotations: b.marks,
    assets: await files(b.assets),
  };

  return { ...data, checksum: digest(data) };
}
export async function archiveBackup(key: string) {
  const batch = await api<Batch & { createdAt: string }>("archives/" + key);
  return backupFromBatch(batch, batch.createdAt);
}
export async function sync(db: LocalRepository, allowTableCopy = false) {
  const q = await db.queue();
  if (!q.since) throw new CloudError(tr("请重新连接工作区"), 401);
  let b = await pull(q.since);
  if (b.latest < q.since) throw Error(tr("云端工作区已变化，请重新连接"));
  const extras = q.assets.filter((a) => !b.assets.includes(a));
  if (q.events.length || q.marks.length || extras.length) {
    await upload(db, extras);
    try {
      await api("push", "POST", {
        events: q.events,
        marks: q.marks,
        assets: extras,
      });
    } catch (e) {
      if (!(e instanceof CloudError && e.conflict)) throw e;
      const id = e.conflict;
      const group = q.events.filter((a) => a.entry.resourceId === id);
      const { log } = await db.history(id);
      const item = replay(log);
      if (
        (item.kind !== "note" && !(allowTableCopy && item.kind === "table")) ||
        !group.length
      )
        throw e;
      const key = group.at(-1)!.entry.id;
      const copy = {
        ...item,
        id: "conflict-" + key,
        revision: 0,
        parent: null,
        detailOf: undefined,
        title: item.title + tr("（冲突副本）"),
        conflictOf: { id, revision: item.revision },
      };
      const fork = entry(copy);
      const header = {
        ...fork,
        id: "conflict-" + key,
        createdAt: group.at(-1)!.entry.createdAt,
        summary: tr("创建冲突副本"),
      };
      const { hash, ...payload } = header;
      await api("push", "POST", {
        events: [
          ...q.events.filter((a) => a.entry.resourceId !== id),
          { entry: { ...payload, hash: digest(payload) } },
        ],
        assets: extras,
        marks: q.marks,
      });
    }
    b = await pull(q.since);
  }
  const incoming = await files(b.assets.filter((a) => !q.assets.includes(a)));
  return db.receive(b.events, b.marks, incoming, b.seq, q);
}
