import { archiveDailyIdentity } from "@luma/contracts";
import { HOME_BOARD_ID, homeBoard } from "@luma/contracts";
import { databaseName, profile, switchSpace, type Profile } from "./spaces";
import { mergeHistory } from "./merge";
import { readBackup } from "@luma/repository";
import { tr } from "./i18n";
import { LocalRepository, type Asset } from "@luma/repository";
import {
  assetHash,
  partLength,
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
    headers: {
      "Content-Type": "application/json",
      "X-Luma": "1",
      ...(profile ? { "X-Luma-User": profile.userId } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw new CloudError(tr("云端连接失败"), res.status);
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
async function retry<T>(operation: () => Promise<T>) {
  for (let i = 0; ; i++) {
    try {
      return await operation();
    } catch (e) {
      if (i >= 2 || (e instanceof CloudError && e.status < 500)) throw e;
      await new Promise((r) => setTimeout(r, 400 * 2 ** i));
    }
  }
}
export async function files(ids: string[]) {
  return Promise.all(
    ids.map(async (id) => {
      const asset = await api<Asset & { parts?: string[] }>("assets/" + id);
      if (asset.parts) {
        const chunks: string[] = [];
        for (const [i, hash] of asset.parts.entries()) {
          const { data } = await retry(() =>
            api<{ data: string }>("assets/" + id + "/parts/" + i),
          );
          if (assetHash(data) !== hash) throw Error(tr("附件校验失败"));
          chunks.push(data);
        }
        asset.data = chunks.join("");
        delete asset.parts;
      }
      if (
        asset.data.startsWith("data:")
          ? digest(asset.data) !== id
          : assetHash(asset.data) !== id
      )
        throw Error(tr("附件校验失败"));
      if (asset.id !== id) throw Error(tr("附件校验失败"));
      return asset;
    }),
  );
}
async function upload(db: LocalRepository, ids: string[]) {
  for (const id of ids) {
    const a = await db.asset(id);
    if (!a) throw Error(tr("附件不可用"));
    if (a.data.length <= partLength || a.data.startsWith("data:"))
      await api("assets/" + id, "PUT", a);
    else {
      const parts: string[] = [];
      for (let i = 0; i < a.data.length; i += partLength) {
        const data = a.data.slice(i, i + partLength),
          hash = assetHash(data),
          path = "asset-parts/" + hash;
        if (!(await retry(() => api<{ exists: boolean }>(path))).exists)
          await retry(() => api(path, "PUT", { data }));
        parts.push(hash);
      }
      await retry(() =>
        api("asset-complete", "POST", {
          parts,
          assetId: id,
          type: a.type,
          name: a.name,
          createdAt: a.createdAt,
        }),
      );
    }
  }
}
export type Choice = "merge" | "cloud" | "separate";
export type Summary = { local: number; remote: number };
export async function connect(
  db: LocalRepository,
  user: Profile,
  choice?: Choice,
): Promise<Summary | undefined> {
  if (profile && profile.userId !== user.userId)
    throw Error(tr("请先退出当前账号，再切换账号"));
  return navigator.locks.request(databaseName(user.userId), async () => {
    const target = new LocalRepository(databaseName(user.userId));
    try {
      const existing = await target.load([]);
      const queue = await target.queue();
      if (queue.since && existing.length) {
        switchSpace(user, true);
        return;
      }
      let batch = await pull(0);
      if (!choice && (await db.hasLocalContent())) {
        const local = readBackup(await db.backup());
        return {
          local: local.resources.length,
          remote: new Set(batch.events.map((e) => e.resourceId)).size,
        };
      }
      // An empty workspace still needs a nonzero sync cursor. Never seed it
      // from this device unless the user explicitly selected upload/merge.
      if (choice === "merge" || !batch.latest) {
        const local = choice === "merge" ? readBackup(await db.backup()) : null;
        const { events, marks } = local
          ? mergeHistory(local, batch.events)
          : { events: [entry(homeBoard([], tr))], marks: [] };
        const assets = local?.assets.map((a) => a.id) ?? [];
        await upload(
          db,
          assets.filter((id) => !batch.assets.includes(id)),
        );
        await api("push", "POST", {
          initialize: !batch.latest,
          expectedSeq: batch.latest,
          events: events.map((entry) => ({ entry })),
          marks: marks.filter((m) => !batch.marks.some((x) => x.id === m.id)),
          assets,
        });
        batch = await pull(0);
        const hashes = new Set(batch.events.map((e) => e.hash));
        if (events.some((e) => !hashes.has(e.hash)))
          throw Error(tr("云端写入校验失败"));
      }
      const data = await backupFromBatch(batch);
      await target.restore(data, existing, batch.seq);
      if (choice === "separate")
        localStorage.setItem(target.name + ":separate", "1");
      switchSpace(user, true);
    } finally {
      await target.close();
    }
  });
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
    const pending: {
      entry: Entry;
      change?: (typeof q.events)[number]["change"];
    }[] = [...q.events];
    const handled = new Set<string>();
    for (;;)
      try {
        await api("push", "POST", {
          events: pending,
          marks: q.marks,
          assets: extras,
        });
        break;
      } catch (e) {
        if (!(e instanceof CloudError && e.conflict)) throw e;
        const id = e.conflict;
        if (handled.has(id)) throw e;
        handled.add(id);
        const group = q.events.filter((a) => a.entry.resourceId === id);
        // Another device can initialize the same system page before the first push.
        // A pristine creation has no user edits to fork. Pull its winning baseline.
        if (
          id === HOME_BOARD_ID &&
          group.length === 1 &&
          group[0].entry.revision === 0 &&
          b.events.some((e) => e.resourceId === id)
        ) {
          pending.splice(
            pending.findIndex((e) => e.entry.resourceId === id),
            1,
          );
          continue;
        }
        const { log } = await db.history(id);
        const item = replay(log);
        if (
          (item.kind !== "note" &&
            !(allowTableCopy && item.kind === "table")) ||
          !group.length
        )
          throw e;
        const key = group.at(-1)!.entry.id;
        const copy = {
          ...item,
          workflows: item.workflows?.map((f) => ({ ...f, enabled: false })),
          id: "conflict-" + key,
          revision: 0,
          parent: null,
          detailOf: undefined,
          title: item.title + tr("（冲突副本）"),
          conflictOf: { id, revision: item.revision },
        };
        const fork = entry(archiveDailyIdentity(copy as Resource));
        const header = {
          ...fork,
          id: "conflict-" + key,
          createdAt: group.at(-1)!.entry.createdAt,
          summary: tr("创建冲突副本"),
        };
        const { hash, ...payload } = header;
        for (let i = pending.length - 1; i >= 0; i--)
          if (pending[i].entry.resourceId === id) pending.splice(i, 1);
        pending.push({ entry: { ...payload, hash: digest(payload) } });
      }
    b = await pull(q.since);
  }
  const incoming = await files(b.assets.filter((a) => !q.assets.includes(a)));
  return db.receive(b.events, b.marks, incoming, b.seq, q);
}
