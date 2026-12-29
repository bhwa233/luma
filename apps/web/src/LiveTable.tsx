import { Input } from "./ui/input";
import { InputGroupTextarea } from "./ui/input-group";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  readSheet,
  writeSheet,
  type SheetResource,
  type Field,
  type Row,
  type TableView,
  type Change,
} from "@luma/contracts";
import { Workspace } from "./workspace-context";
import Grid from "./Grid";
import { Button } from "./ui/button";
import "./style.css";
import "./studio.css";

type Page = {
  title: string;
  mode: "read" | "edit" | "full";
  revision: number;
  fields: Field[];
  rows: Row[];
  views?: TableView[];
  primary?: string;
  keyField?: string;
};
const endpoint = "/api/public/links/" + location.pathname.split("/").pop();
const guestHeaders: Record<string, string> = {};
const independent = endpoint.includes("/g-");
const fallback = { id: "default", title: "默认视图", sort: false, filter: "" };
function decode(p: Page): SheetResource {
  const views = p.views?.length ? p.views : [fallback];
  return writeSheet(
    {
      id: "shared",
      kind: "table",
      parent: null,
      title: p.title,
      revision: p.revision,
      primary: p.primary,
      fields: p.fields,
      rows: p.rows,
      views: views.map((v) => ({ ...v, readOnly: p.mode === "read" })),
    },
    { op: "command", label: "" },
  )[0];
}
// Only transport changes to exposed fields. The worker owns all hidden data.
function mutations(
  before: SheetResource,
  next: SheetResource,
  change: Change,
  page: Page,
) {
  const out: object[] = [];
  if (
    page.mode === "full" &&
    change.op === "field" &&
    (!change.before || change.before.title !== change.after.title)
  ) {
    const f = change.after;
    out.push({
      op: "field",
      ...(change.before ? { id: f.id } : { createId: f.id }),
      title: f.title,
      type: f.type,
    });
  }
  if (page.mode === "full" && change.op === "view" && change.after) {
    const v = change.after;
    if (
      !change.before ||
      JSON.stringify(change.before.order) !== JSON.stringify(v.order) ||
      ["title", "filter", "sort"].some(
        (k) => change.before![k as keyof TableView] !== v[k as keyof TableView],
      )
    )
      out.push({
        op: "view",
        ...(change.before ? { id: v.id } : { createId: v.id }),
        title: v.title,
        filter: v.filter,
        sort: v.sort,
        ...(change.before &&
        JSON.stringify(change.before.order) !== JSON.stringify(v.order)
          ? { order: v.order }
          : {}),
      });
  }
  if (page.mode === "full") {
    if (change.op === "command") {
      const existing = new Set(before.fields?.map((f) => f.id));
      for (const f of next.fields ?? [])
        if (!existing.has(f.id) && f.type === "text")
          out.push({
            op: "field",
            createId: f.id,
            title: f.title,
            type: f.type,
          });
    }
    if (change.op === "field" && !change.before) {
      for (const { after: v } of change.viewChanges)
        if (v.order)
          out.push({
            op: "view",
            id: v.id,
            title: v.title,
            filter: v.filter,
            sort: v.sort,
            order: v.order,
          });
    }
  }
  const prior = new Map(before.rows.map((r) => [r.id, r]));
  const anchors = new Map<string, string>();
  let right: string | undefined;
  for (let i = next.rows.length - 1; i >= 0; i--) {
    const id = next.rows[i].id;
    if (prior.has(id)) right = id;
    else if (right) anchors.set(id, right);
  }
  for (const r of next.rows) {
    const old = prior.get(r.id);
    prior.delete(r.id);
    if (old === r) continue;
    const cells = Object.fromEntries(
      next
        .fields!.filter(
          (f) => !old || (r.cells[f.id] ?? "") !== (old.cells[f.id] ?? ""),
        )
        .map((f) => [f.id, r.cells[f.id] ?? ""]),
    );
    if (Object.keys(cells).length)
      out.push({
        op: "save",
        ...(old
          ? { row: r.id }
          : { createId: r.id, beforeRecordId: anchors.get(r.id) }),
        cells,
      });
  }
  for (const row of prior.keys()) out.push({ op: "delete", row });
  return out;
}
function SharedGrid({ initial }: { initial: Page }) {
  const [nickname, name] = useState(""),
    [recovery, keep] = useState("");
  const [first] = useState(() => decode(initial));
  const [table, set] = useState<SheetResource | undefined>(first),
    [message, say] = useState("");
  const page = useRef<Page | undefined>(initial),
    base = useRef<SheetResource | undefined>(undefined);
  const queue = useRef(Promise.resolve()),
    epoch = useRef(0),
    pending = useRef(0),
    draft = useRef(false);
  if (!base.current) base.current = readSheet(first);
  async function load(force = false) {
    const n = epoch.current,
      revision = page.current?.revision;
    try {
      const r = await fetch(endpoint, {
        credentials: "omit",
        cache: "no-store",
        headers: guestHeaders,
      });
      if (!r.ok) {
        if (n === epoch.current) {
          set(undefined);
          say("分享不可用，请刷新重试");
        }
        return;
      }
      const data: Page = await r.json();
      if ("locked" in data) {
        set(undefined);
        say("密码已变更，请刷新重试");
        return;
      }
      if (
        n !== epoch.current ||
        (!force &&
          (pending.current ||
            draft.current ||
            revision !== page.current?.revision))
      )
        return;
      if (
        !force &&
        page.current?.revision === data.revision &&
        page.current.mode === data.mode
      )
        return;
      const next = decode(data);
      page.current = data;
      base.current = readSheet(next);
      draft.current = false;
      set(next);
      say("");
    } catch {
      say("连接中断，请刷新重试");
    }
  }
  useEffect(() => {
    const id = setInterval(() => {
      if (
        !document.hidden &&
        !pending.current &&
        !draft.current &&
        !document.querySelector(
          "[role=dialog],.vgrid input:focus,.vgrid textarea:focus",
        )
      )
        void load();
    }, 15000);
    return () => clearInterval(id);
  }, []);
  const p = page.current;
  if (!table || !p) return <p role="status">{message}</p>;
  function save(next: SheetResource, change: Change) {
    if (!p || !base.current) return;
    if (p.mode === "read" && change.op !== "view") return;
    const decoded = readSheet(next);
    const before = base.current;
    const persisted = new Set(before.rows.map((r) => r.id));
    const rows = p.keyField
      ? decoded.rows.filter(
          (r) => r.cells[p.keyField!]?.trim() || persisted.has(r.id),
        )
      : decoded.rows;
    draft.current = rows.length !== decoded.rows.length;
    const plan = { ...decoded, rows };
    const ops = mutations(before, plan, change, p);
    set(next);
    base.current = plan;
    if (!ops.length) {
      if (!pending.current) say(draft.current ? "请输入键字段后保存" : "");
      return;
    }
    const token = epoch.current;
    pending.current++;
    say("正在保存…");
    queue.current = queue.current.then(async () => {
      try {
        if (token !== epoch.current) return;
        const r = await fetch(endpoint, {
          method: "POST",
          credentials: "omit",
          headers: {
            ...guestHeaders,
            "Content-Type": "application/json",
            "X-Luma": "1",
          },
          body: JSON.stringify({
            expectedRevision: p.revision,
            ...(independent ? { nickname } : {}),
            mutationId: crypto.randomUUID(),
            change: ops.length === 1 ? ops[0] : { op: "batch", changes: ops },
          }),
        });
        if (!r.ok) throw Error();
        p.revision = ((await r.json()) as { revision: number }).revision;
        if (pending.current === 1)
          say(draft.current ? "请输入键字段后保存" : "已保存");
      } catch {
        if (independent)
          keep(
            JSON.stringify(
              base.current?.rows.map((row) => row.cells),
              null,
              2,
            ),
          );
        epoch.current++;
        set(undefined);
        await load(true);
        say("未能确认保存。请检查最新记录、必填项和重复值。");
      } finally {
        pending.current--;
      }
    });
  }
  function unavailable(): never {
    throw Error("工作区功能不可用");
  }
  return (
    <Workspace.Provider
      value={{
        guest: p.mode,
        items: [table],
        all: [table],
        ready: true,
        get db(): never {
          return unavailable();
        },
        save: unavailable,
        open: unavailable,
        saveLinked: unavailable,
        convertMap: unavailable,
        transfer: unavailable,
        merge: unavailable,
      }}
    >
      <div className="workspace">
        <main>
          <header>
            <b>Luma</b>
            <span className="truncate">{table.title}</span>
            <small className="shrink-0">
              {{ read: "仅查看", edit: "可编辑", full: "完全编辑" }[p.mode]}
            </small>
            {independent && p.mode !== "read" && (
              <Input
                className="max-w-28"
                maxLength={30}
                placeholder="昵称（可选）"
                value={nickname}
                onChange={(e) => name(e.target.value)}
              />
            )}
            <span role="status" className="text-xs">
              {message}
            </span>
            {recovery && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  navigator.clipboard.writeText(recovery).then(
                    () => {
                      keep("");
                      say("已复制之前的表格草稿");
                    },
                    () => say("无法访问剪贴板"),
                  )
                }
              >
                复制表格草稿
              </Button>
            )}
            <Button
              className="ml-auto"
              variant="outline"
              size="sm"
              onClick={() =>
                navigator.clipboard.writeText(location.href).then(
                  () => say("已复制"),
                  () => say("请复制地址栏链接"),
                )
              }
            >
              复制链接
            </Button>
          </header>
          <section className="page-table">
            <h1 className="mb-3 text-xl font-semibold">{table.title}</h1>
            <Grid
              key={p.mode}
              requiredKey={p.keyField}
              table={table}
              notes={[]}
              open={unavailable}
              save={save}
            />
          </section>
        </main>
      </div>
    </Workspace.Provider>
  );
}
document.documentElement.dataset.theme = matchMedia(
  "(prefers-color-scheme:dark)",
).matches
  ? "dark"
  : "light";
document.title = "共享表格 · Luma";
const seed = document.getElementById("public-data")!;
type Note = {
  note: true;
  title: string;
  revision: number;
  mode: "read" | "edit";
  blocks: { type: string; text: string }[];
};
type PublicPage = Page | Note | { locked: true };
const initial: PublicPage = JSON.parse(seed.textContent!);
seed.remove();
function GuestNote({ note }: { note: Note }) {
  const [blocks, set] = useState(note.blocks),
    [append, more] = useState(""),
    [nickname, name] = useState(""),
    [revision, rev] = useState(note.revision);
  const [dirty, mark] = useState(false),
    [busy, wait] = useState(false),
    [message, say] = useState(""),
    [failed, error] = useState(false);
  const writable = note.mode === "edit";
  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function save() {
    wait(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "omit",
        headers: {
          ...guestHeaders,
          "Content-Type": "application/json",
          "X-Luma": "1",
        },
        body: JSON.stringify({
          nickname,
          mutationId: crypto.randomUUID(),
          expectedRevision: revision,
          change: { texts: blocks.map((b) => b.text), append },
        }),
      });
      if (!res.ok) throw Error();
      rev(((await res.json()) as { revision: number }).revision);
      if (append.trim()) set([...blocks, { type: "paragraph", text: append }]);
      more("");
      mark(false);
      error(false);
      say("已保存");
    } catch {
      error(true);
      say(
        "保存未确认，版本或权限可能已变更。草稿仍在当前页，请先复制再核对最新内容。",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="h-dvh overflow-y-auto bg-muted/30">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-border bg-background p-3 text-sm">
        <strong>Luma</strong>
        <span className="truncate max-w-[32vw]">{note.title}</span>
        <small>{writable ? "可编辑" : "仅查看"}</small>
        {writable && (
          <>
            <Input
              className="ml-auto w-28"
              placeholder="昵称（可选）"
              maxLength={30}
              value={nickname}
              onChange={(e) => name(e.target.value)}
            />
            <Button size="sm" disabled={!dirty || busy} onClick={save}>
              {busy ? "保存中…" : "保存修改"}
            </Button>
          </>
        )}
      </div>
      <div className="max-w-3xl mx-auto p-3 sm:py-8">
        <div role="status" className="text-sm mb-3">
          {failed || !dirty ? message : "有未保存的修改"}
          {failed && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  navigator.clipboard.writeText(
                    [...blocks.map((b) => b.text), append].join("\n"),
                  )
                }
              >
                复制草稿
              </Button>
              <a
                className="ml-3 underline"
                href={location.href}
                target="_blank"
                rel="noreferrer"
              >
                查看最新版
              </a>
            </>
          )}
        </div>
        <article className="bg-background border border-border rounded-xl p-5 sm:p-12 min-h-[66vh] space-y-3">
          <h1 className="text-2xl font-bold break-words pb-5">{note.title}</h1>
          {blocks.map((b, i) => {
            const style =
              "whitespace-pre-wrap break-words leading-7 " +
              (b.type === "heading"
                ? "font-semibold text-lg"
                : b.type === "codeBlock"
                  ? "font-mono bg-muted"
                  : "");
            return writable ? (
              <InputGroupTextarea
                key={i}
                className={
                  style +
                  " block w-full rounded p-1 [field-sizing:content] focus-visible:outline-ring"
                }
                rows={1}
                disabled={busy}
                maxLength={30000}
                aria-label={"正文 " + (i + 1)}
                value={b.text}
                onChange={(e) => {
                  mark(true);
                  set(
                    blocks.map((x, k) =>
                      k === i ? { ...x, text: e.target.value } : x,
                    ),
                  );
                }}
              />
            ) : (
              <p key={i} className={style}>
                {b.text}
              </p>
            );
          })}
          {writable && (
            <InputGroupTextarea
              disabled={busy}
              maxLength={30000}
              className="w-full p-1 [field-sizing:content]"
              placeholder="添加段落…"
              value={append}
              onChange={(e) => {
                mark(true);
                more(e.target.value);
              }}
            />
          )}
        </article>
      </div>
    </div>
  );
}
function Guest() {
  const [page, open] = useState(initial),
    [pass, enter] = useState(""),
    [busy, wait] = useState(false),
    [message, say] = useState("");
  if ("locked" in page)
    return (
      <div className="h-dvh grid place-items-center p-5">
        <div className="w-full max-w-sm p-6 border border-border rounded-xl space-y-4">
          <strong>Luma</strong>
          <h1 className="font-semibold text-xl">需要密码才能访问</h1>
          <Input
            type="password"
            placeholder="访问密码"
            value={pass}
            maxLength={128}
            onChange={(e) => enter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !busy) void unlock();
            }}
          />
          <div role="status" className="text-sm">
            {message}
          </div>
          <Button className="w-full" disabled={!pass || busy} onClick={unlock}>
            确认进入
          </Button>
        </div>
      </div>
    );
  async function unlock() {
    wait(true);
    try {
      const headers = { "X-Link-Password": encodeURIComponent(pass) };
      const res = await fetch(endpoint, {
        cache: "no-store",
        credentials: "omit",
        headers: { ...headers, "X-Link-Open": "1" },
      });
      if (!res.ok) throw Error();
      const data = (await res.json()) as PublicPage;
      if ("locked" in data) {
        say("访问密码不正确");
        return;
      }
      Object.assign(guestHeaders, headers);
      enter("");
      open(data);
    } catch {
      say("链接不可用或访问频繁，请稍后重试");
    } finally {
      wait(false);
    }
  }
  document.title = page.title + " · Luma";
  return "note" in page ? (
    <GuestNote note={page} />
  ) : (
    <SharedGrid initial={page} />
  );
}
createRoot(document.getElementById("root")!).render(<Guest />);
