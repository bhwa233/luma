import { useState, useMemo, useRef } from "react";
import {
  valueColors,
  type Field,
  type Row,
  type TableView,
} from "@luma/contracts";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { BoardSelect } from "./BoardSelect";
import { ChoicePicker } from "./ChoicePicker";
import { useCanvasGrid } from "./CanvasGrid";
import type { TYPES } from "@visactor/vtable";
function tags(f: Field): TYPES.ICustomRenderFuc | undefined {
  if (f.type !== "choice" && f.type !== "multi") return;
  const context = document.createElement("canvas").getContext("2d")!;
  context.font = "13px system-ui";
  const dark = matchMedia("(prefers-color-scheme:dark)").matches;
  return ({ dataValue, rect }) => {
    const text = String(dataValue ?? "");
    const values = text ? text.split("，") : [];
    const colors = valueColors(f, text);
    const elements: TYPES.ICustomRenderElements = [];
    const width = rect?.width ?? 200;
    let x = 14;
    for (const [i, label] of values.entries()) {
      const w = Math.ceil(context.measureText(label).width);
      if (x + w + (i === values.length - 1 ? 10 : 42) > width && i > 0) {
        elements.push({
          type: "text",
          text: "+" + (values.length - i),
          x,
          y: 23,
          fontSize: 12,
          textBaseline: "middle",
          fill: dark ? "#aaa" : "#555",
        });
        break;
      }
      const color = colors[i] || "#888888";
      elements.push({
        type: "rect",
        x: x - 6,
        y: 11,
        width: Math.max(0, Math.min(width - x, w + 12)),
        height: 24,
        radius: 4,
        fill: color + (dark ? "55" : "38"),
      });
      elements.push({
        type: "text",
        text: label,
        x,
        y: 23,
        textBaseline: "middle",
        fontFamily: "system-ui",
        fontSize: 13,
        fill: dark ? "#eee" : "#222",
        maxLineWidth: width - 25,
        ellipsis: true,
      });
      x += w + 20;
    }
    return {
      elements,
      expectedWidth: x,
      expectedHeight: 46,
      renderDefault: false,
    };
  };
}
import "./live-table.css";
export type LivePage = {
  live: true;
  title: string;
  mode: string;
  fields: Field[];
  rows: Row[];
  revision: number;
  views?: TableView[];
};
type Draft = {
  revision: number;
  op: "save" | "field" | "view" | "delete";
  id?: string;
  cells: Record<string, string>;
  title: string;
  type: string;
  single?: string;
  filter: string;
  sort: boolean;
};
const types = {
  text: "文本",
  multi: "多选",
  choice: "单选",
  number: "数字",
  date: "日期",
  url: "网址",
  check: "复选框",
};
export function LiveTable({
  data,
  endpoint,
  load,
}: {
  data: LivePage;
  endpoint: string;
  load: () => Promise<void>;
}) {
  const { fields, mode, views = [] } = data;
  const full = mode === "full",
    edit = mode !== "read";
  const [draft, set] = useState<Draft>(),
    [pick, choose] = useState<string>(),
    [msg, say] = useState(""),
    [busy, wait] = useState(false);
  const [view, select] = useState(""),
    [query, search] = useState(""),
    [order, sort] = useState(""),
    [column, filter] = useState("");
  const active = views.find((v) => v.id === view);
  const options = fields.map((f) => ({ value: f.id, label: f.title }));
  const rows = useMemo(() => {
    const text = query.trim().toLowerCase();
    const list = data.rows.filter(
      (r) =>
        !text ||
        fields.some(
          (f) =>
            (!column || column === f.id) &&
            r.cells[f.id]?.toLowerCase().includes(text),
        ),
    );
    const activeField = fields.find((f) => f.id === order);
    if (activeField)
      list.sort((a, b) =>
        activeField.type === "number"
          ? Number(a.cells[order]) - Number(b.cells[order])
          : a.cells[order].localeCompare(b.cells[order], "zh", {
              numeric: true,
            }),
      );
    return list;
  }, [data, query, column, order]);
  const blank: Draft = {
    revision: data.revision,
    op: "save",
    cells: {},
    title: "",
    type: "text",
    filter: query,
    sort: order === fields[0]?.id,
  };
  function open(d: Partial<Draft>) {
    say("");
    set({ ...blank, ...d });
    choose(
      d.single &&
        ["multi", "choice"].includes(
          fields.find((f) => f.id === d.single)?.type ?? "",
        )
        ? d.single
        : undefined,
    );
  }
  function patch(d: Partial<Draft>) {
    set((old) => old && { ...old, ...d });
  }
  function close() {
    set(undefined);
    choose(undefined);
  }
  const selected = fields.find((f) => f.id === pick);
  async function commit(d: Draft) {
    if (busy) return;
    wait(true);
    say("");
    const { op, id, title, type, cells, filter, sort } = d;
    const change =
      op === "field"
        ? { op, id, title, type }
        : op === "view"
          ? { op, id, title, filter, sort }
          : op === "delete"
            ? { op, row: id }
            : { op, row: id, cells };
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        credentials: "omit",
        headers: { "X-Luma": "1", "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: d.revision,
          mutationId: crypto.randomUUID(),
          change,
        }),
      });
      await load();
      if (!r.ok) {
        say(
          r.status === 429
            ? "操作频繁，请稍后再试"
            : "未保存。请检查重复值、必填项或关闭后重新打开最新记录。",
        );
        return;
      }
      close();
      say("已保存");
    } catch {
      say("网络中断，请刷新核对结果");
    } finally {
      wait(false);
    }
  }
  const latest = useRef({ rows, open, fields });
  latest.current = { rows, open, fields };
  const records = useMemo(
    () =>
      rows.map((r, i) => ({
        ...Object.fromEntries(
          Object.entries(r.cells).map(([id, v]) => ["cell_" + id, v]),
        ),
        id: r.id,
        __index: String(i + 1),
        __action: "删除",
      })),
    [rows],
  );
  const { host } = useCanvasGrid(
    () => ({
      defaultRowHeight: 46,
      autoFillWidth: true,
      columns: [
        { title: "#", field: "__index", width: 48 },
        ...fields.map((f) => ({
          title: f.title,
          field: "cell_" + f.id,
          width: f.type === "multi" ? 320 : 185,
          customRender: tags(f),
        })),
        ...(edit ? [{ field: "__action", title: "操作", width: 74 }] : []),
      ],
    }),
    (table) => {
      table.on("click_cell", ({ col, row }) => {
        const { rows, open, fields } = latest.current;
        const f = fields[col - 1],
          r = rows[row - 1];
        if (!row) {
          if (full && f)
            open({ op: "field", id: f.id, title: f.title, type: f.type });
          return;
        }
        if (!r) return;
        if (col > fields.length && edit) open({ op: "delete", id: r.id });
        else
          open({
            id: r.id,
            cells: f && edit ? { [f.id]: r.cells[f.id] } : r.cells,
            single: edit ? f?.id : undefined,
          });
      });
    },
    [JSON.stringify(fields), mode],
    records,
    true,
  );
  return (
    <div className="live-page">
      <header>
        <b>Luma</b>
        <strong>{data.title}</strong>
        <span>● {full ? "完全编辑" : edit ? "可编辑" : "仅查看"}</span>
        <Button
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
      <section>
        <h1>{data.title}</h1>
        <div className="live-bar">
          {views.map((v) => (
            <Button
              key={v.id}
              aria-pressed={view === v.id}
              onClick={() => {
                select(v.id);
                search(v.filter);
                filter("");
                sort(v.sort ? fields[0]?.id : "");
              }}
            >
              {v.title}
            </Button>
          ))}
          {full && (
            <>
              <Button onClick={() => open({ op: "view" })}>＋ 新增视图</Button>
              {active && (
                <Button
                  onClick={() =>
                    open({ op: "view", id: active.id, title: active.title })
                  }
                >
                  编辑视图
                </Button>
              )}
              <Button onClick={() => open({ op: "field" })}>＋ 新增字段</Button>
            </>
          )}
          <Input
            type="search"
            aria-label="搜索记录"
            placeholder="搜索记录…"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <BoardSelect
            label="筛选字段"
            options={[{ value: "", label: "筛选" }, ...options]}
            value={column}
            change={filter}
          />
          <BoardSelect
            label="排序字段"
            options={[{ value: "", label: "排序" }, ...options]}
            value={order}
            change={sort}
          />
          {edit && (
            <Button className="dir-confirm" onClick={() => open({})}>
              ＋ 新增记录
            </Button>
          )}
        </div>
        <div className="live-grid" ref={host} aria-label="共享表格" />
        <small>
          共 {rows.length} 条记录 ·{" "}
          {edit ? "点击单元格编辑，点击行号打开记录" : "点击查看记录"}
          {full ? "，点击列头修改字段名" : ""}
        </small>
        {!draft && <p role="status">{msg}</p>}
      </section>
      {draft && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v && !busy) close();
          }}
        >
          <DialogContent className="dir-dialog live-dialog">
            <DialogTitle>
              {draft.op === "delete"
                ? "删除此记录？"
                : draft.op === "field"
                  ? draft.id
                    ? "修改字段"
                    : "新增字段"
                  : draft.op === "view"
                    ? draft.id
                      ? "编辑视图"
                      : "新增视图"
                    : !edit
                      ? "查看记录"
                      : draft.id
                        ? "编辑记录"
                        : "新增记录"}
            </DialogTitle>
            {selected ? (
              <ChoicePicker
                key={selected.id}
                inline
                anchor={{}}
                field={selected}
                value={draft.cells[selected.id] ?? ""}
                save={(v) => {
                  const cells = { ...draft.cells, [selected.id]: v };
                  if (draft.single) {
                    patch({ cells });
                    void commit({ ...draft, cells });
                  } else {
                    patch({ cells });
                    choose(undefined);
                  }
                }}
                close={() => {
                  choose(undefined);
                  if (draft.single && !busy) close();
                }}
              />
            ) : (
              <>
                {draft.op === "save" &&
                  fields
                    .filter((f) => !draft.single || f.id === draft.single)
                    .map((f) => {
                      const v = draft.cells[f.id] ?? "";
                      const put = (value: string) =>
                        patch({ cells: { ...draft.cells, [f.id]: value } });
                      return (
                        <div key={f.id}>
                          <small>{f.title}</small>
                          {!edit ? (
                            <span>{v || "—"}</span>
                          ) : f.type === "multi" || f.type === "choice" ? (
                            <Button
                              aria-label={f.title}
                              onClick={() => choose(f.id)}
                            >
                              {v || "选择或新建选项"}
                            </Button>
                          ) : f.type === "check" ? (
                            <Switch
                              aria-label={f.title}
                              checked={v === "true"}
                              onCheckedChange={(b) => put(String(b))}
                            />
                          ) : (
                            <Input
                              aria-label={f.title}
                              type={f.type}
                              value={v}
                              onChange={(e) => put(e.target.value)}
                            />
                          )}
                        </div>
                      );
                    })}
                {(draft.op === "field" || draft.op === "view") && (
                  <Input
                    placeholder="名称"
                    value={draft.title}
                    onChange={(e) => patch({ title: e.target.value })}
                  />
                )}
                {draft.op === "field" && !draft.id && (
                  <BoardSelect
                    label="字段类型"
                    value={draft.type}
                    change={(type) => patch({ type })}
                    options={Object.entries(types).map(([value, label]) => ({
                      value,
                      label,
                    }))}
                  />
                )}
                {draft.op === "view" && (
                  <>
                    <Input
                      placeholder="筛选关键词"
                      value={draft.filter}
                      onChange={(e) => patch({ filter: e.target.value })}
                    />
                    <label>
                      首列升序{" "}
                      <Switch
                        checked={draft.sort}
                        onCheckedChange={(sort) => patch({ sort })}
                      />
                    </label>
                  </>
                )}
                {draft.op === "delete" && (
                  <p>
                    {
                      data.rows.find((r) => r.id === draft.id)?.cells[
                        fields[0].id
                      ]
                    }{" "}
                    · 将从原表删除
                  </p>
                )}
                {edit && (
                  <Button
                    className="dir-confirm"
                    disabled={busy}
                    onClick={() => commit(draft)}
                  >
                    {draft.op === "delete" ? "确认删除" : "保存"}
                  </Button>
                )}
              </>
            )}
            {msg && <p role="status">{msg}</p>}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
