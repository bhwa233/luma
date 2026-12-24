import { BoardSelect } from "./BoardSelect";
import { tr } from "./i18n";
import { useState } from "react";
import {
  boardRows,
  shareable,
  initialFields,
  kinds,
  roles,
  type Resource,
  type SheetResource,
  type Board,
  type Source,
  type Tile,
} from "@luma/contracts";
import { names, labels, methods, tile, infer } from "./boardModel";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
export default function Settings({
  board,
  items,
  mode,
  close,
  save,
}: {
  board: Board;
  items: Resource[];
  mode: string;
  close: () => void;
  save: (b: Board) => void;
}) {
  const [b, set] = useState(board),
    [q, find] = useState("");
  const tables = items.filter((r): r is SheetResource => r.kind === "table");
  const [t, update] = useState<Tile>(
    board.tiles.find((x) => x.id === mode) ??
      tile("metric", tr("指标卡"), 3, 2),
  );
  const patch = (p: Partial<Tile>) => update({ ...t, ...p });
  const setSource = (s: Source, p: Partial<Source>) =>
    set({
      ...b,
      sources: b.sources.map((x) => (x === s ? { ...s, ...p } : x)),
    });
  const target = items.find((r) => r.id === t.target);
  const source = mode === "sources",
    publish = mode === "share",
    adding = mode === "add";
  const preview = source ? boardRows(b, items).slice(0, 5) : [];
  const url = ["image", "web"].includes(t.type);
  return (
    <Dialog open onOpenChange={(v) => !v && close()}>
      <DialogContent className="wb-dialog sm:max-w-4xl max-h-[90dvh] overflow-auto">
        <DialogTitle>
          {source
            ? tr("跨表数据源与字段映射")
            : publish
              ? tr("公开范围")
              : adding
                ? tr("添加组件")
                : tr("设置组件")}
        </DialogTitle>
        {source ? (
          <>
            <div className="wb-tools">
              {tables.map((r) => (
                <label key={r.id}>
                  <input
                    type="checkbox"
                    checked={b.sources.some((s) => s.table === r.id)}
                    onChange={(e) =>
                      set({
                        ...b,
                        sources: e.target.checked
                          ? [...b.sources, infer(r)]
                          : b.sources.filter((s) => s.table !== r.id),
                      })
                    }
                  />
                  {r.title}
                </label>
              ))}
              {!tables.length && tr("请先创建多维表格")}
            </div>
            <div style={{ overflow: "auto" }}>
              <table>
                <thead>
                  <tr>
                    <th>{tr("统一字段")}</th>
                    {b.sources.map((s) => (
                      <th key={s.table}>
                        {tables.find((r) => s.table === r.id)?.title ||
                          tr("已失效")}{" "}
                        <button
                          onClick={() =>
                            set({
                              ...b,
                              sources: b.sources.filter((x) => x !== s),
                            })
                          }
                        >
                          ×
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(["view", ...roles, "done", "pending"] as const).map((k) => (
                    <tr key={k}>
                      <td>
                        {k === "view"
                          ? tr("来源视图")
                          : k === "done"
                            ? tr("完成时写入")
                            : k === "pending"
                              ? tr("取消完成")
                              : labels[k]}
                      </td>
                      {b.sources.map((s) => {
                        const table = tables.find((r) => r.id === s.table),
                          fs = table?.fields ?? initialFields,
                          status = fs.find((f) => f.id === s.status);
                        const opts =
                          k === "view"
                            ? (table?.views ?? [])
                            : k === "done" || k === "pending"
                              ? (status?.options ?? []).map((x) => ({
                                  id: x,
                                  title: x,
                                }))
                              : fs.filter(
                                  (f) =>
                                    !f.system &&
                                    (k === "place"
                                      ? f.type === "location"
                                      : k === "date"
                                        ? f.type === "date"
                                        : k === "value"
                                          ? f.type === "number"
                                          : k === "status"
                                            ? ["choice", "check"].includes(
                                                f.type,
                                              )
                                            : [
                                                "text",
                                                "choice",
                                                "multi",
                                                "number",
                                              ].includes(f.type)),
                                );
                        return (
                          <td key={s.table}>
                            <BoardSelect
                              label={k + " " + table?.title}
                              value={s[k] ?? ""}
                              change={(v) => {
                                const f = fs.find((f) => f.id === v);
                                setSource(s, {
                                  [k]: v || undefined,
                                  ...(k === "status"
                                    ? {
                                        done: f?.options?.at(-1),
                                        pending: f?.options?.[0],
                                      }
                                    : {}),
                                });
                              }}
                              options={[
                                {
                                  value: "",
                                  label: k === "view" ? tr("全部记录") : "—",
                                },
                                ...opts.map((o) => ({
                                  value: o.id,
                                  label: o.title,
                                })),
                              ]}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <b>{tr("合并预览")}</b>
            {preview.map((r) => (
              <div key={r.table + r.id}>
                {[r.title, r.origin, r.date, r.status].join(" · ")}
              </div>
            ))}
          </>
        ) : publish ? (
          <>
            <p>
              {tr(
                "仅当你开启分享后生效。公开数据组件会将所选来源的已勾选的映射值发送给访客，用于联动筛选。请先移除敏感映射。个人组件始终隐藏。",
              ) + " "}
            </p>
            <b>{tr("公开字段")}</b>
            <div className="wb-tools">
              {roles.map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={!b.excluded?.includes(k)}
                    onChange={(e) =>
                      set({
                        ...b,
                        excluded: e.target.checked
                          ? b.excluded?.filter((x) => x !== k)
                          : [...(b.excluded ?? []), k],
                      })
                    }
                  />
                  {labels[k]}
                </label>
              ))}
            </div>
            <b>{tr("公开组件")}</b>
            {b.tiles
              .filter((x) => !x.hidden)
              .map((x) => (
                <label key={x.id}>
                  <input
                    type="checkbox"
                    checked={shareable(x) && x.public !== false}
                    disabled={!shareable(x)}
                    onChange={(e) =>
                      set({
                        ...b,
                        tiles: b.tiles.map((v) =>
                          v === x ? { ...x, public: e.target.checked } : v,
                        ),
                      })
                    }
                  />
                  {x.title} {!shareable(x) && " " + tr("· 仅自己")}
                </label>
              ))}
            {(
              ["address", "notes", "navigation", "download", "details"] as const
            ).map((k, i) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={b[k] ?? (i === 2 || i === 4)}
                  onChange={(e) => set({ ...b, [k]: e.target.checked })}
                />
                {
                  [
                    tr("地图地址"),
                    tr("地图备注"),
                    tr("地图导航"),
                    tr("地图下载"),
                    tr("选择地点后展示摘要"),
                  ][i]
                }
              </label>
            ))}
          </>
        ) : (
          <>
            {adding && (
              <>
                <input
                  value={q}
                  placeholder={tr("搜索组件")}
                  onChange={(e) => find(e.target.value)}
                />
                <div className="wb-tools">
                  {kinds
                    .filter((k) =>
                      names[k].toLowerCase().includes(q.trim().toLowerCase()),
                    )
                    .map((k) => (
                      <button
                        aria-pressed={t.type === k}
                        key={k}
                        onClick={() =>
                          update(
                            tile(
                              k,
                              names[k],
                              k === "map" ? 12 : k === "metric" ? 3 : 6,
                              k === "map" ? 12 : k === "metric" ? 2 : 6,
                            ),
                          )
                        }
                      >
                        {names[k]}
                      </button>
                    ))}
                </div>
              </>
            )}
            <label>
              {tr("组件标题")}{" "}
              <input
                value={t.title}
                maxLength={120}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>
            <div className="wb-tools">
              {(["w", "h", "mobile"] as const).map((k, i) => (
                <label key={k}>
                  {[tr("宽度"), tr("高度"), tr("手机顺序")][i]}{" "}
                  <input
                    type="number"
                    min={i === 2 ? 0 : 2}
                    max={[12, 24, 40][i]}
                    value={t[k] ?? b.tiles.findIndex((v) => v.id === t.id) + 1}
                    onChange={(e) =>
                      patch({
                        [k]: Math.min(
                          [12, 24, 40][i],
                          Math.max(
                            i === 2 ? 0 : 2,
                            Math.round(+e.target.value),
                          ),
                        ),
                      })
                    }
                  />
                </label>
              ))}
            </div>
            {["pie", "rank", "pivot", "bar", "line"].includes(t.type) && (
              <label>
                {tr("分组依据")}{" "}
                <BoardSelect
                  label={tr("分组依据")}
                  value={t.by ?? "group"}
                  change={(v) => patch({ by: v as Tile["by"] })}
                  options={(
                    ["group", "category", "date", "status"] as const
                  ).map((value) => ({ value, label: labels[value] }))}
                />
              </label>
            )}
            {["metric", "pie", "rank", "pivot", "bar", "line"].includes(
              t.type,
            ) && (
              <label>
                {tr("统计方式")}{" "}
                <BoardSelect
                  label={tr("统计方式")}
                  value={t.method ?? "count"}
                  change={(v) => patch({ method: v as Tile["method"] })}
                  options={Object.entries(methods)
                    .filter(
                      ([k]) =>
                        t.type === "metric" ||
                        ["sum", "avg", "count"].includes(k),
                    )
                    .map(([value, label]) => ({ value, label }))}
                />
              </label>
            )}
            {["note", "quick", "links", "button"].includes(t.type) && (
              <label>
                {tr("目标页面")}{" "}
                <BoardSelect
                  label={tr("目标页面")}
                  value={t.target || ""}
                  change={(v) =>
                    patch({
                      target: v || undefined,
                      flow: undefined,
                      block: undefined,
                    })
                  }
                  options={[
                    { value: "", label: tr("选择目标") },
                    ...items
                      .filter((r) =>
                        t.type === "quick"
                          ? r.kind === "table" ||
                            (r.kind === "note" &&
                              !r.pageStyle?.locked &&
                              !r.pageStyle?.board)
                          : t.type === "note"
                            ? r.kind === "note"
                            : t.type === "button"
                              ? r.kind === "table"
                              : true,
                      )
                      .map((r) => ({ value: r.id, label: r.title })),
                  ]}
                />
              </label>
            )}
            {t.type === "note" && target?.kind === "note" && (
              <BoardSelect
                label={tr("全部正文")}
                value={t.block ?? ""}
                change={(v) => patch({ block: v || undefined })}
                options={[
                  { value: "", label: tr("全部正文") },
                  ...(target.doc.content ?? []).flatMap((n, i) =>
                    typeof n.attrs?.block_id === "string"
                      ? [
                          {
                            value: n.attrs.block_id,
                            label: tr("第") + " " + (i + 1) + " " + tr("块"),
                          },
                        ]
                      : [],
                  ),
                ]}
              />
            )}
            {t.type === "button" && (
              <BoardSelect
                label={tr("选择手动工作流")}
                value={t.flow ?? ""}
                change={(v) => patch({ flow: v || undefined })}
                options={[
                  { value: "", label: tr("选择手动工作流") },
                  ...(target?.workflows ?? [])
                    .filter((f) => f.enabled && f.live?.trigger === "manual")
                    .map((f) => ({ value: f.id, label: f.live?.name ?? f.id })),
                ]}
              />
            )}
            {(url || t.type === "text" || t.type === "links") && (
              <textarea
                placeholder={t.type === "text" ? tr("正文") : "https://"}
                maxLength={4000}
                value={t.body ?? ""}
                onChange={(e) => patch({ body: e.target.value })}
              />
            )}
            {![
              "image",
              "web",
              "text",
              "links",
              "note",
              "quick",
              "recent",
              "favorites",
              "inbox",
              "button",
            ].includes(t.type) && (
              <small>
                {tr(
                  "使用本工作台的「数据源」配置，所有数据组件共享筛选条件。",
                ) + " "}
              </small>
            )}
          </>
        )}
        <div className="wb-tools">
          <Button variant="outline" onClick={close}>
            {tr("取消") + " "}
          </Button>
          <Button
            onClick={() =>
              save(
                source || publish
                  ? b
                  : {
                      ...b,
                      tiles: adding
                        ? [...b.tiles, t]
                        : b.tiles.map((x) => (x.id === mode ? t : x)),
                    },
              )
            }
          >
            {adding ? tr("添加到工作台") : tr("保存设置")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
