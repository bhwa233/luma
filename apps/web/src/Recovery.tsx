import { FieldSelect } from "./BoardSelect";
import { useEffect, useState } from "react";
import {
  type Resource,
  copyDraftNote,
  resourceSchema,
  digest,
} from "@luma/contracts";
import {
  type LocalRepository,
  readBackup,
  type Backup,
} from "@luma/repository";
import { Button } from "./ui/button";
import { tr } from "./i18n";
import { prefix, profile } from "./spaces";
import { download } from "./download";
import { getSchema } from "@tiptap/react";
import { extensions } from "./data";
const session = crypto.randomUUID();
const draftPrefix = prefix + "luma-draft:";
const frequency = prefix + "backup-days";
const problem = prefix + "backup-error";
function draftKey(id: string) {
  return draftPrefix + session + ":" + id;
}
export function discardLocal(id: string) {
  localStorage.removeItem(draftKey(id));
}
export function stageDraft(item: Resource) {
  if (item.deleted || (item.kind !== "note" && item.kind !== "table")) return;
  try {
    const key = draftKey(item.id),
      raw = JSON.stringify(item);
    localStorage.setItem(key, raw);
    return () => {
      if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
    };
  } catch {
    return;
  }
}
export function Drafts({
  db,
  recover,
  disabled,
}: {
  db: LocalRepository;
  recover: (item: Resource) => Promise<boolean | undefined>;
  disabled: boolean;
}) {
  const [drafts, set] = useState<
    { key: string; raw: string; item: Resource }[]
  >([]);
  const [error, warn] = useState("");
  const [confirm, ask] = useState("");
  useEffect(() => {
    let live = true;
    async function load() {
      const entries = [];
      const active = await navigator.locks?.query().catch(() => undefined);
      const held = new Set(active?.held?.map((l) => l.name));
      for (const key of Object.keys(localStorage).filter(
        (k) =>
          k.startsWith(draftPrefix) && !k.startsWith(draftPrefix + session),
      )) {
        try {
          if (
            held.has(draftPrefix + key.slice(draftPrefix.length).split(":")[0])
          )
            continue;
          const raw = localStorage.getItem(key)!;
          const item = resourceSchema.parse(JSON.parse(raw)) as Resource;
          if (item.kind !== "note" && item.kind !== "table") continue;
          const saved = await db.current(item.id);
          if (saved && digest(saved) === digest(item)) {
            if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
            continue;
          }
          entries.push({ key, item, raw });
        } catch {
          warn(tr("无法读取草稿"));
        }
      }
      if (live) set(entries);
    }
    void load();
    const lease = new AbortController();
    if (navigator.locks)
      void navigator.locks
        .request(
          draftPrefix + session,
          { signal: lease.signal },
          () =>
            new Promise<void>((resolve) =>
              lease.signal.addEventListener("abort", () => resolve(), {
                once: true,
              }),
            ),
        )
        .catch(() => {});
    return () => {
      lease.abort();
      live = false;
    };
  }, [db]);
  const entry = drafts[0];
  if (!entry) return error ? <p role="alert">{error}</p> : null;
  const { item, key, raw } = entry;
  function clear() {
    if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
    set(drafts.slice(1));
    ask("");
    warn("");
  }
  return (
    <div
      role="alert"
      className="draft-recovery flex gap-2 flex-wrap items-center text-sm"
    >
      <span>
        {tr("发现未保存草稿")} · {item.title} ({drafts.length})
      </span>
      <Button
        size="sm"
        disabled={disabled}
        onClick={async () => {
          try {
            const title = item.title + tr("（草稿副本）");
            const copy: Resource =
              item.kind === "note"
                ? copyDraftNote(item, title)
                : {
                    ...item,
                    id: crypto.randomUUID(),
                    title,
                    parent: null,
                    revision: 0,
                    workflows: undefined,
                    reminders: undefined,
                    importPath: undefined,
                    importBatch: undefined,
                    importRevision: undefined,
                  };
            if (copy.kind === "note")
              getSchema(extensions).nodeFromJSON(copy.doc).check();
            if (copy.kind === "table") {
              copy.fields = copy.fields?.map((f) => ({
                ...f,
                inverse: undefined,
                targetTable:
                  f.targetTable === item.id ? copy.id : f.targetTable,
              }));
              delete copy.mapOrigin;
              copy.rules = [];
              copy.runs = [];
              copy.recordTemplates = [];
              copy.recordDefaults = {};
            }
            if (await recover(copy)) clear();
          } catch {
            warn(tr("无法读取草稿"));
          }
        }}
      >
        {tr("恢复为副本")}
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => download("draft.json", raw)}
      >
        {tr("导出草稿")}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => (confirm === key ? clear() : ask(key))}
      >
        {tr(confirm === key ? "确认丢弃" : "丢弃草稿")}
      </Button>
      {error}
    </div>
  );
}
const signal = () => window.dispatchEvent(new Event("luma-snapshots"));
export function useBackups(db: LocalRepository, ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    let running = false;
    const tick = async () => {
      const days = Number(localStorage.getItem(frequency));
      if (running || ![1, 7].includes(days)) return;
      running = true;
      try {
        await db.capture(days * 86400000);
        localStorage.removeItem(problem);
      } catch {
        localStorage.setItem(problem, "1");
      } finally {
        running = false;
        signal();
      }
    };
    const interval = setInterval(tick, 60000);
    void tick();
    window.addEventListener("luma-schedule", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", tick);
      window.removeEventListener("luma-schedule", tick);
    };
  }, [db, ready]);
}
export function Snapshots({
  db,
  disabled,
  preview,
}: {
  db: LocalRepository;
  disabled: boolean;
  preview: (data: Backup) => void;
}) {
  const [keys, set] = useState<string[]>([]),
    [error, warn] = useState(""),
    [confirm, ask] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    const load = () =>
      void db
        .snapshots()
        .then((k) => set(k.reverse()))
        .catch(() => warn(tr("读取失败")));
    load();
    window.addEventListener("luma-snapshots", load);
    return () => window.removeEventListener("luma-snapshots", load);
  }, [db]);
  async function run(action: () => Promise<void>) {
    wait(true);
    warn("");
    try {
      await action();
      signal();
    } catch (e) {
      warn(tr((e as Error).message));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="backup-history grid gap-2 py-3 text-sm">
      <div className="flex gap-3 items-center flex-wrap">
        <label>
          {tr("本机自动备份")}{" "}
          <FieldSelect
            className="border p-1 rounded-md"
            defaultValue={localStorage.getItem(frequency) ?? "0"}
            change={(nextValue) => {
              localStorage.setItem(frequency, nextValue);
              window.dispatchEvent(new Event("luma-schedule"));
            }}
          >
            <option value="0">{tr("关闭")}</option>
            <option value="1">{tr("每天")}</option>
            <option value="7">{tr("每周")}</option>
          </FieldSelect>
        </label>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled || busy}
          onClick={() => run(() => db.capture())}
        >
          {tr("创建本机备份")}
        </Button>
      </div>
      <p className="settings-copy">
        {tr(
          "工作区打开时定期备份，错过后下次打开补做。仅保留最近五份，清除浏览器数据会一起删除。",
        )}
      </p>
      {keys.map((key) => (
        <div key={key} className="flex items-center gap-1 flex-wrap">
          <span className="mr-auto">
            {new Date(Number(key.slice(9))).toLocaleString()}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || disabled || !!profile}
            onClick={() =>
              run(async () => {
                const data = readBackup(await db.snapshot(key));
                const schema = getSchema(extensions);
                for (const r of data.resources)
                  if (r.kind === "note") schema.nodeFromJSON(r.doc).check();
                preview(data);
              })
            }
          >
            {tr("预览恢复")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              run(async () =>
                download(
                  "Luma-" + key.slice(9) + ".luma",
                  await db.snapshot(key),
                ),
              )
            }
          >
            {tr("下载")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              confirm !== key
                ? ask(key)
                : run(async () => {
                    await db.snapshot(key, true);
                    ask("");
                  })
            }
          >
            {tr(confirm === key ? "确认删除" : "删除备份")}
          </Button>
        </div>
      ))}
      {localStorage.getItem(problem) && (
        <p role="alert">{tr("自动备份失败，请检查剩余空间并导出备份。")}</p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

