import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import "./share-links.css";
type Row = { label: string; aliases: string[]; id: string; items: string[] };
type Data = {
  title: string;
  canPropose: boolean;
  revision: number;
  rows: Row[];
  items: string[];
  mode: string;
  notes: {
    scope: string;
    actor: string;
    row: string;
    items: string[];
    text: string;
    url?: string;
    time: number;
  }[];
};
const endpoint = "/api/public/links/" + location.pathname.split("/").pop();
function Directory() {
  const [data, set] = useState<Data>(),
    [query, filter] = useState(""),
    [message, say] = useState(""),
    [target, open] = useState<{ row: string; item?: string }>(),
    [actor, name] = useState(""),
    [text, write] = useState(""),
    [url, source] = useState(""),
    [search, find] = useState(""),
    [chosen, select] = useState<string[]>([]),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const [scope, scopeTo] = useState("relation");
  const generation = useRef(0);
  async function load() {
    const seq = ++generation.current;
    try {
      const r = await fetch(endpoint, { credentials: "omit" });
      if (seq !== generation.current) return;
      if (!r.ok) {
        set(undefined);

        say(r.status === 429 ? "访问频繁，请稍后刷新" : "分享已失效或不可用");
        return;
      }
      const next = (await r.json()) as Data & { live?: boolean };
      if (seq !== generation.current) return;
      if (next.live === true && Array.isArray(next.rows)) {
        root.unmount();
        document
          .querySelectorAll('link[rel="stylesheet"]')
          .forEach((el) => el.remove());
        const mount = document.createElement("div");
        mount.id = "root";
        mount.textContent = "正在加载表格…";
        document.getElementById("links")!.replaceWith(mount);
        const script = document.createElement("script");
        script.type = "module";
        script.src = "/live-grid.js";
        script.onerror = () => {
          mount.textContent = "表格加载失败，请刷新重试";
        };
        document.body.appendChild(script);
        return;
      }
      if (seq === generation.current) set(next);
    } catch {
      if (seq === generation.current) say("网络异常，正在重试");
    }
  }
  useEffect(() => {
    if (target) return;
    load();
    const id = setInterval(() => {
      if (!document.hidden) load();
    }, 15000);
    return () => {
      generation.current++;
      clearInterval(id);
    };
  }, [target, endpoint]);
  const row = data?.rows.find((r) => r.id === target?.row),
    item = target?.item;
  function start(r: Row, item?: string, label = false) {
    scopeTo(label ? "label" : "relation");
    select([]);
    write("");
    find("");
    source("");
    warn("");
    say("");
    open({ row: r.id, item });
  }
  async function submit(kind: string) {
    if (busy || !row) return;
    wait(true);
    warn("");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json", "X-Luma": "1" },
        body: JSON.stringify({
          kind,
          scope: kind === "note" ? scope : "relation",
          row: row.id,
          items: kind === "create" ? [search.trim()] : item ? [item] : chosen,
          actor: actor.trim() || "匿名",
          mutationId: crypto.randomUUID(),
          text,
          url: url || undefined,
        }),
      });
      if (!r.ok) {
        warn(
          r.status === 429
            ? "操作频繁，请稍后再试"
            : "提交失败，请检查链接、来源地址或最新关联。",
        );
        return;
      }
      const { state } = (await r.json()) as { state: string };
      say(
        state === "pending"
          ? "已提交审核"
          : kind === "note"
            ? "标注已保存"
            : "已添加关联",
      );
      open(undefined);
    } catch {
      warn("连接中断，请刷新后确认提交结果");
    } finally {
      wait(false);
    }
  }

  if (!data) return <p role="status">{message || "加载中…"}</p>;
  const add = ["edit", "suggest"].includes(data.mode),
    read = data.mode === "read";
  const matches = data.rows.filter((r) =>
    [r.label, ...r.aliases, ...r.items].some((s) =>
      s.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const available = data.items.filter((s) => !row?.items.includes(s));
  return (
    <>
      <header>
        <b>Luma</b>
        <span>{read ? "只读" : add ? "协作清单" : "可标注"}</span>
        <Button
          variant="plain"
          onClick={() =>
            navigator.clipboard.writeText(location.href).then(
              () => say("链接已复制"),
              () => say("请复制地址栏链接"),
            )
          }
        >
          复制链接
        </Button>
      </header>
      <section className="directory">
        <h1>{data.title}</h1>
        <div className="dir-bar">
          <Input
            plain
            type="search"
            placeholder="搜索标签、别名或股票"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          <span>共 {matches.length} 个标签</span>
        </div>
        <p role="status">{message}</p>
        <table>
          <thead>
            <tr>
              <th>标签</th>
              <th>股票</th>
            </tr>
          </thead>
          <tbody>
            {matches.map((r) => (
              <tr key={r.id}>
                <td>
                  <Button
                    variant="plain"
                    onClick={() => start(r, undefined, true)}
                  >
                    {r.label}
                    {data.notes.some(
                      (n) => n.scope === "label" && n.row === r.id,
                    ) && " · 标注"}
                  </Button>
                  <small>{r.aliases.join(" · ")}</small>
                </td>
                <td>
                  <div className="dir-items">
                    {r.items.map((s) => (
                      <Button
                        variant="plain"
                        key={s}
                        onClick={() => start(r, s)}
                      >
                        {s}
                        {data.notes.some(
                          (n) =>
                            (n.row === r.id || n.scope === "stock") &&
                            n.items.includes(s),
                        ) && " · 标注"}
                      </Button>
                    ))}
                    {add && (
                      <Button
                        variant="plain"
                        aria-label={"添加至" + r.label}
                        onClick={() => start(r)}
                      >
                        ＋
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!matches.length && <p>暂无匹配</p>}
      </section>
      {row && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v && !busy) open(undefined);
          }}
        >
          <DialogContent className="dir-dialog">
            <DialogTitle>
              {item || (scope === "label" ? "标签标注" : "添加股票")} ·{" "}
              {row.label}
            </DialogTitle>
            {item || scope === "label" ? (
              <>
                {item && (
                  <div className="dir-items">
                    <Button
                      variant="plain"
                      aria-pressed={scope === "relation"}
                      onClick={() => scopeTo("relation")}
                    >
                      关联标注
                    </Button>
                    <Button
                      variant="plain"
                      aria-pressed={scope === "stock"}
                      onClick={() => scopeTo("stock")}
                    >
                      股票标注
                    </Button>
                  </div>
                )}
                {data.notes
                  .filter(
                    (n) =>
                      n.scope === scope &&
                      (scope === "stock" || n.row === row.id) &&
                      (!item || n.items.includes(item)),
                  )
                  .map((n, i) => (
                    <article key={i}>
                      <small>
                        {n.actor} · {new Date(n.time).toLocaleString()}
                      </small>
                      {n.text}{" "}
                      {n.url && (
                        <a rel="noreferrer" target="_blank" href={n.url}>
                          来源
                        </a>
                      )}
                    </article>
                  ))}
                {item && (
                  <p>
                    所属标签：
                    {data.rows
                      .filter((r) => r.items.includes(item))
                      .map((r) => r.label)
                      .join("、")}
                  </p>
                )}
                {!item && <p>{row.items.join("、")}</p>}
              </>
            ) : (
              <>
                <Input
                  plain
                  type="search"
                  placeholder="搜索或粘贴多个股票名称"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                  onPaste={(e) => {
                    const values = e.clipboardData
                      .getData("text")
                      .split(/[，,、;；\n\t]+/)
                      .map((v) => v.trim())
                      .filter(Boolean);
                    if (values.length < 2) return;
                    e.preventDefault();
                    const next = [
                      ...new Set([
                        ...chosen,
                        ...values.filter((s) => available.includes(s)),
                      ]),
                    ];
                    select(next.slice(0, 50));
                    find("");
                    const missing = values.filter(
                      (s) => !data.items.includes(s),
                    );
                    warn(
                      [
                        missing.length
                          ? "未在库中找到：" + missing.join("、")
                          : "",
                        next.length > 50 ? "每次最多 50 个" : "",
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    );
                  }}
                />
                <div className="dir-items">
                  {chosen.map((s) => (
                    <Button
                      variant="plain"
                      key={s}
                      onClick={() => select(chosen.filter((x) => x !== s))}
                    >
                      {s} ×
                    </Button>
                  ))}
                </div>
                {data.canPropose &&
                  search.trim() &&
                  !data.items.includes(search.trim()) && (
                    <Button
                      variant="plain"
                      disabled={busy || search.trim().length > 200}
                      onClick={() => submit("create")}
                    >
                      建议新增「{search.trim()}」并关联
                    </Button>
                  )}
                <div className="dir-items dir-library">
                  {available
                    .filter(
                      (s) =>
                        !chosen.includes(s) &&
                        s.toLowerCase().includes(search.trim().toLowerCase()),
                    )
                    .map((s) => (
                      <Button
                        variant="plain"
                        key={s}
                        disabled={chosen.length >= 50}
                        onClick={() => select([...chosen, s])}
                      >
                        {s}
                      </Button>
                    ))}
                </div>
              </>
            )}
            {!read && (
              <>
                <Input
                  plain
                  placeholder="昵称（可选，访客自填）"
                  maxLength={40}
                  value={actor}
                  onChange={(e) => name(e.target.value)}
                />
                <Input
                  plain
                  placeholder={
                    item || scope === "label"
                      ? (scope === "label"
                          ? "标签"
                          : scope === "stock"
                            ? "股票"
                            : "关联") + "标注（协作者可见）"
                      : "补充说明（可选）"
                  }
                  maxLength={1000}
                  value={text}
                  onChange={(e) => write(e.target.value)}
                />
                <Input
                  plain
                  placeholder="来源网址（可选）"
                  type="url"
                  value={url}
                  onChange={(e) => source(e.target.value)}
                />
                {error && <span role="alert">{error}</span>}
                <div className="dir-bar">
                  {item && add && (
                    <Button
                      variant="plain"
                      disabled={busy}
                      onClick={() => submit("remove")}
                    >
                      建议移除
                    </Button>
                  )}
                  <Button
                    className="dir-confirm"
                    variant="plain"
                    disabled={
                      busy ||
                      (item || scope === "label"
                        ? !text.trim()
                        : !chosen.length)
                    }
                    onClick={() =>
                      submit(item || scope === "label" ? "note" : "add")
                    }
                  >
                    {item || scope === "label"
                      ? "保存标注"
                      : data.mode === "edit"
                        ? "确认添加"
                        : "提交审核"}
                  </Button>
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
const root = createRoot(document.getElementById("links")!);
root.render(<Directory />);
