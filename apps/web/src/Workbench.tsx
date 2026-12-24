import { Ellipsis } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
import { BoardSelect } from "./BoardSelect";
import { tr } from "./i18n";
import { useState, useMemo, useContext } from "react";
import {
  boardRows,
  digest,
  boardSchema,
  publicBoard,
  cellWire,
  primaryField,
  initialFields,
  plainText,
  remindersOf,
  type Resource,
  type Board,
  type BoardRow,
  type SheetResource,
  type Tile,
  type NoteResource,
} from "@luma/contracts";
import { Workspace } from "./References";
import { create } from "./data";
import { prefix } from "./spaces";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { templates, template } from "./boardModel";
import BoardAI from "./BoardAI";
import Settings from "./BoardSettings";
import BoardCanvas from "./BoardCanvas";
const start = prefix + "start-board";
function Quick({ target }: { target?: Resource }) {
  const [v, set] = useState(""),
    [msg, notify] = useState("");
  const { save } = useContext(Workspace);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!target || !v.trim()) return;
        try {
          let ok;
          if (target.kind === "table") {
            const row = {
              id: crypto.randomUUID(),
              cells: { [primaryField(target).id]: v.trim() },
            };
            ok = await save(
              { ...target, rows: [...target.rows, row] },
              { op: "insert", row },
            );
          } else if (
            target.kind === "note" &&
            !target.pageStyle?.locked &&
            !target.pageStyle?.board
          ) {
            ok = await save(
              {
                ...target,
                doc: {
                  ...target.doc,
                  content: [
                    ...(target.doc.content ?? []),
                    {
                      type: "paragraph",
                      attrs: { block_id: crypto.randomUUID() },
                      content: [{ type: "text", text: v.trim() }],
                    },
                  ],
                },
              },
              { op: "command", label: tr("快速记录") },
            );
          }
          if (ok) {
            set("");
            notify(tr("已保存"));
          } else notify(tr("未写入，请检查目标与字段要求"));
        } catch {
          notify(tr("无法写入，请检查目标"));
        }
      }}
    >
      <textarea
        placeholder={
          target
            ? tr("写入") + " " + target.title
            : tr("编辑布局，选择目标笔记或表格")
        }
        value={v}
        onChange={(e) => set(e.target.value)}
      />
      <Button disabled={!target || !v.trim()}>{tr("保存记录")}</Button> {msg}
    </form>
  );
}
export default function Workbench({
  page,
  insert,
}: {
  page?: NoteResource;
  insert: (r: Resource) => void;
}) {
  const { items, save, open, ready } = useContext(Workspace);
  const tables = items.filter((r): r is SheetResource => r.kind === "table");
  const boards = items.filter((r) => r.kind === "note" && r.pageStyle?.board);
  const base = useMemo(
    () => page?.pageStyle?.board ?? template(0, tables),
    [page, ready, items],
  );
  const [draft, set] = useState<Board>(),
    [back, undo] = useState<Board[]>([]),
    [ahead, redo] = useState<Board[]>([]),
    [mode, dialog] = useState(""),
    [version, track] = useState(0),
    [error, warn] = useState(""),
    [preview, show] = useState(false),
    [startup, setStart] = useState(localStorage.getItem(start) || "");
  const board = draft ?? base;
  const config = useMemo(
    () => (preview ? publicBoard(board) : board),
    [board, preview],
  );
  const rows = useMemo(
    () => boardRows(config, items, preview),
    [config, items, preview],
  );
  const recent: string[] = JSON.parse(
    localStorage.getItem(prefix + "board-recent") || "[]",
  );
  function change(b: Board) {
    const result = boardSchema.safeParse(b);
    if (!result.success)
      return warn(tr("请检查配置，最多 40 个组件和 10 个数据源"));
    warn("");
    dialog("");
    if (!draft) track(page?.revision ?? 0);
    undo([...back.slice(-39), board]);
    redo([]);
    set(result.data);
  }
  function exit() {
    set(undefined);
    undo([]);
    redo([]);
    warn("");
  }
  function launch(id: string) {
    setStart(id);
    localStorage.setItem(prefix + "board-enabled", "1");
    if (id) localStorage.setItem(start, id);
    else localStorage.removeItem(start);
  }
  function make(title: string, b: Board) {
    const n = create("note", null, title);
    if (n.kind !== "note") return;
    n.pageStyle = { fullWidth: true, board: b };
    if (!startup && !localStorage.getItem(prefix + "board-enabled"))
      launch(n.id);
    insert(n);
  }
  async function finish() {
    if (!draft) return;
    if (!page) return make(tr("我的首页"), draft);
    if (version !== page.revision || page.pageStyle?.locked)
      return warn(tr("页面已变化，请取消后重新编辑"));
    if (digest(base) === digest(draft)) return exit();
    const ok = await save(
      { ...page, pageStyle: { ...page.pageStyle, board: draft } },
      { op: "command", label: tr("更新工作台") },
    );
    if (ok) exit();
  }
  function patch(t: Tile, p: Partial<Tile>) {
    change({
      ...board,
      tiles: board.tiles.map((v) => (v === t ? { ...v, ...p } : v)),
    });
  }
  function record(r: BoardRow) {
    const target = tables.find((t) => t.id === r.table);
    if (target) {
      sessionStorage.setItem(prefix + "reminder-row:" + r.table, r.id);
      open(target);
    }
  }
  function toggle(r: BoardRow) {
    const s = board.sources.find((s) => s.table === r.table),
      raw = tables.find((t) => t.id === r.table);
    if (!s?.status || !raw) return;
    const t = raw,
      f = (t.fields ?? initialFields).find((f) => f.id === s.status);
    if (
      t.views?.find((v) => v.id === s.view)?.readOnly ||
      !f ||
      !["choice", "check"].includes(f.type)
    )
      return warn(tr("该视图或状态字段不可编辑"));
    const value =
      f.type === "check" ? (r.done ? "" : "1") : r.done ? s.pending : s.done;
    if (
      value === undefined ||
      (f.type === "choice" && !f.options?.includes(value))
    )
      return warn(tr("请先设置完成和取消完成的字段值"));
    const next = {
      ...t,
      rows: t.rows.map((x) =>
        x.id === r.id
          ? { ...x, cells: { ...x.cells, [f.id]: cellWire(f, value) } }
          : x,
      ),
    };
    save(next, { op: "command", label: tr("工作台更新任务") });
  }
  function extra(t: Tile) {
    const target = items.find((r) => r.id === t.target);
    const url = t.body?.match(/^https:\/\//i) ? t.body : "";
    const link = (r: Resource) => (
      <button className="wb-line" key={r.id} onClick={() => open(r)}>
        {r.title || tr("未命名")}
        <span>↗</span>
      </button>
    );
    switch (t.type) {
      case "links":
        return (
          <div className="wb-tools">
            <button onClick={() => insert(create("note", null, ""))}>
              {tr("＋ 新建笔记") + " "}
            </button>
            <button onClick={() => insert(create("table", null, ""))}>
              {tr("＋ 新建表格") + " "}
            </button>
            {target && link(target)}
            {url && (
              <a href={url} target="_blank" rel="noreferrer">
                {t.title} ↗
              </a>
            )}
          </div>
        );
      case "quick":
        return <Quick target={target} />;
      case "favorites":
        return items.some((r) => r.favorite)
          ? items.filter((r) => r.favorite).map(link)
          : tr("收藏页面后会出现在这里");
      case "recent":
        return recent
          .filter((id) => id !== page?.id)
          .map((id) => items.find((r) => r.id === id))
          .map((r) => r && link(r));
      case "inbox":
        return items.flatMap((r) =>
          remindersOf(r)
            .filter((m) => !m.archived)
            .map((m) => (
              <button
                className="wb-line"
                key={r.id + m.id}
                onClick={() => open(r)}
              >
                {m.title}
                <small>{new Date(m.due).toLocaleString()}</small>
              </button>
            )),
        );
      case "note":
        return target?.kind === "note" ? (
          <>
            {link(target)}
            <div style={{ whiteSpace: "pre-wrap" }}>
              {plainText(
                t.block
                  ? (target.doc.content?.find(
                      (n) => n.attrs?.block_id === t.block,
                    ) ?? { type: "paragraph" })
                  : target.doc,
              )}
            </div>
          </>
        ) : (
          tr("请选择笔记")
        );
      case "image":
        return (
          url && <img src={url} referrerPolicy="no-referrer" alt={t.title} />
        );
      case "web":
        return (
          url && (
            <iframe
              title={t.title}
              width="100%"
              height="100%"
              sandbox=""
              src={url}
              referrerPolicy="no-referrer"
            />
          )
        );
      case "button":
        return target?.kind === "table" &&
          target.workflows?.some(
            (f) => f.id === t.flow && f.enabled && f.live?.trigger === "manual",
          )
          ? target.rows.map((r) => (
              <button
                className="wb-line"
                key={r.id}
                onClick={() => {
                  if (confirm(tr("确认运行") + " " + t.title + "？"))
                    save(target, {
                      op: "command",
                      label: t.title,
                      runFlow: t.flow,
                      runRecord: r.id,
                    });
                }}
              >
                {r.cells[primaryField(target).id]} {tr("· 运行") + " "}
              </button>
            ))
          : tr("请选择已启用的手动工作流");
    }
  }
  return (
    <div className="wb">
      {!page && <h1>{tr("我的首页")}</h1>}
      <div className="wb-tools wb-top">
        {preview ? (
          <>
            <b>{tr("访客预览")}</b>
            <button onClick={() => show(false)}>{tr("退出预览")}</button>
          </>
        ) : draft ? (
          <>
            <Button onClick={() => dialog("add")}>{tr("＋ 添加组件")}</Button>
            <button onClick={() => dialog("sources")}>{tr("数据源")}</button>
            <BoardAI
              title={page?.title || tr("默认首页")}
              board={board}
              apply={change}
            />
            <button
              disabled={!back.length}
              onClick={() => {
                redo([...ahead, board]);
                set(back.at(-1));
                undo(back.slice(0, -1));
              }}
            >
              {tr("撤销") + " "}
            </button>
            <button
              disabled={!ahead.length}
              onClick={() => {
                undo([...back, board]);
                set(ahead.at(-1));
                redo(ahead.slice(0, -1));
              }}
            >
              {tr("重做") + " "}
            </button>
            <button onClick={() => dialog("share")}>{tr("公开范围")}</button>
            <button
              onClick={() =>
                change({ ...board, tiles: template(0, tables).tiles })
              }
            >
              {tr("恢复默认布局") + " "}
            </button>
            <button onClick={exit}>{tr("取消")}</button>
            <Button onClick={finish}>{tr("完成")}</Button>
          </>
        ) : (
          <>
            <BoardSelect
              label={tr("切换工作台")}
              value={page?.id ?? ""}
              change={(v) => {
                const r = boards.find((r) => r.id === v);
                if (r) open(r);
                else location.hash = "/desk";
              }}
              options={[
                { value: "", label: tr("默认首页") },
                ...boards.map((b) => ({ value: b.id, label: b.title })),
              ]}
            />
            <button onClick={() => dialog("new")}>{tr("＋ 新建工作台")}</button>
            <BoardSelect
              label={tr("启动页面")}
              value={startup}
              change={launch}
              options={[
                { value: "", label: tr("恢复上次页面") },
                { value: "/desk", label: tr("启动 · 默认首页") },
                ...boards.map((b) => ({
                  value: b.id,
                  label: tr("启动 ·") + " " + b.title,
                })),
              ]}
            />
            <button onClick={() => show(true)}>{tr("访客预览")}</button>
            <Button
              disabled={!ready || page?.pageStyle?.locked}
              onClick={() => {
                track(page?.revision ?? 0);
                set(board);
              }}
            >
              {tr("编辑布局") + " "}
            </Button>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {draft && (
        <p>
          {tr("拖动标题调整顺序，拖动右下角调整大小。") + " "}
          {!page && tr("完成后将保存为独立工作台。")}
        </p>
      )}
      {!board.sources.length && !preview && (
        <small>{tr("编辑布局 → 数据源，选择表格并设置字段映射。")}</small>
      )}
      <BoardCanvas
        key={String(preview)}
        board={config}
        rows={rows}
        notes={
          items.filter((r) => r.kind === "note" && !r.pageStyle?.board).length
        }
        open={preview ? undefined : record}
        toggle={preview || draft ? undefined : toggle}
        extra={preview ? undefined : extra}
        move={
          draft
            ? (id, target) => {
                const tiles = board.tiles.slice(),
                  from = tiles.findIndex((t) => t.id === id),
                  to = tiles.findIndex((t) => t.id === target);
                if (from >= 0 && from !== to) {
                  tiles.splice(to, 0, tiles.splice(from, 1)[0]);
                  change({ ...board, tiles });
                }
              }
            : undefined
        }
        resize={draft ? (t, w, h) => patch(t, { w, h }) : undefined}
        edit={
          draft
            ? (t) => (
                <>
                  <button onClick={() => dialog(t.id)}>{tr("设置")}</button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={tr("操作") + " " + t.title}
                      render={<Button variant="ghost" size="icon-xs" />}
                    >
                      <Ellipsis size={16} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {([-1, 1] as const).map((step) => {
                        const i = board.tiles.indexOf(t),
                          j = i + step;
                        return (
                          <DropdownMenuItem
                            key={step}
                            disabled={!board.tiles[j]}
                            onClick={() => {
                              const tiles = board.tiles.slice();
                              [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
                              change({ ...board, tiles });
                            }}
                          >
                            {step === -1 ? tr("前移") : tr("后移")}
                          </DropdownMenuItem>
                        );
                      })}
                      <DropdownMenuItem
                        onClick={() =>
                          change({
                            ...board,
                            tiles: [
                              ...board.tiles,
                              { ...t, id: crypto.randomUUID() },
                            ],
                          })
                        }
                      >
                        {tr("复制")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => patch(t, { hidden: !t.hidden })}
                      >
                        {t.hidden ? tr("显示") : tr("隐藏")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() =>
                          change({
                            ...board,
                            tiles: board.tiles.filter((x) => x !== t),
                          })
                        }
                      >
                        {tr("删除")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              )
            : undefined
        }
      />
      {mode === "new" ? (
        <Dialog open onOpenChange={() => dialog("")}>
          <DialogContent>
            <DialogTitle>{tr("新建工作台")}</DialogTitle>
            {templates.map((name, i) => (
              <Button
                key={name}
                variant="outline"
                onClick={() => {
                  dialog("");
                  make(name, template(i, tables));
                }}
              >
                {name}
              </Button>
            ))}
          </DialogContent>
        </Dialog>
      ) : (
        mode && (
          <Settings
            board={board}
            mode={mode}
            items={items}
            close={() => dialog("")}
            save={change}
          />
        )
      )}
    </div>
  );
}
