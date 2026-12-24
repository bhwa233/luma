import { FieldSelect } from "./BoardSelect";
import { useState, useContext, type ReactNode } from "react";
import {
  detailLayout,
  detailLayoutSchema,
  checkLayout,
  initialFields,
  readSheet,
  incomingIds,
  primaryField,
  type SheetResource,
  type Field,
  type Row,
} from "@luma/contracts";
import { Workspace } from "./References";
import { calculate, ids } from "./derived";
import { displayValue } from "./field-values";
import { prefix } from "./spaces";
import { tr } from "./i18n";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
export const modes = { dialog: "居中弹窗", side: "侧边打开", full: "全屏打开" };
export function LayoutSettings({
  table,
  done,
}: {
  table: SheetResource;
  done: () => void;
}) {
  const { save, all } = useContext(Workspace);
  const [draft, change] = useState(() => detailLayout(table));
  const [error, warn] = useState("");
  const fields = table.fields ?? initialFields;
  const groups = [
    ...new Set(draft.fields.map((f) => f.section.trim()).filter(Boolean)),
  ];
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) done();
      }}
    >
      <DialogContent className="studio config-rail max-h-[90dvh] overflow-auto">
        <DialogTitle>{tr("详情布局")}</DialogTitle>
        <div className="flex flex-wrap gap-4">
          <FieldSelect
            aria-label={tr("打开方式")}
            value={draft.mode}
            change={(nextValue) =>
              change({ ...draft, mode: nextValue as keyof typeof modes })
            }
          >
            {Object.entries(modes).map(([key, label]) => (
              <option value={key} key={key}>
                {tr(label)}
              </option>
            ))}
          </FieldSelect>
          <label>
            <input
              type="checkbox"
              checked={draft.columns === 2}
              onChange={(e) =>
                change({ ...draft, columns: e.target.checked ? 2 : 1 })
              }
            />{" "}
            {tr("双栏")}
          </label>
          <label>
            <input
              type="checkbox"
              checked={draft.hideEmpty}
              onChange={(e) =>
                change({ ...draft, hideEmpty: e.target.checked })
              }
            />{" "}
            {tr("隐藏空值")}
          </label>
        </div>
        <p className="text-muted-foreground">
          {tr("填写相同分区名的字段将放在一起。置顶字段始终优先显示。")}
        </p>
        {draft.fields.map((f, i) => {
          const field = fields.find((v) => v.id === f.id);
          if (!field) return null;
          function patch(value: Partial<typeof f>) {
            change({
              ...draft,
              fields: draft.fields.map((v, j) =>
                i === j ? { ...v, ...value } : v,
              ),
            });
          }
          return (
            <div className="flex gap-2 items-center" key={f.id}>
              <span className="w-24 truncate">{field.title}</span>
              <Input
                className="min-w-0 flex-1"
                aria-label={field.title + " " + tr("分区")}
                maxLength={80}
                placeholder={tr("分区")}
                value={f.section}
                onChange={(e) => patch({ section: e.target.value })}
              />
              <label>
                <input
                  type="checkbox"
                  aria-label={field.title + " " + tr("置顶")}
                  checked={f.pinned}
                  onChange={(e) => patch({ pinned: e.target.checked })}
                />{" "}
                {tr("置顶")}
              </label>
              {field.type === "relation" && (
                <label>
                  <input
                    type="checkbox"
                    aria-label={field.title + " " + tr("关联表格")}
                    checked={f.related}
                    onChange={(e) => patch({ related: e.target.checked })}
                  />{" "}
                  {tr("关联表格")}
                </label>
              )}
            </div>
          );
        })}
        {groups.map((group) => (
          <label key={group}>
            <input
              type="checkbox"
              checked={draft.collapsed.includes(group)}
              onChange={(e) =>
                change({
                  ...draft,
                  collapsed: e.target.checked
                    ? [...draft.collapsed, group]
                    : draft.collapsed.filter((v) => v !== group),
                })
              }
            />{" "}
            {tr("默认折叠")} · {group}
          </label>
        ))}
        {error && <p role="alert">{error}</p>}
        <Button
          onClick={() => {
            try {
              const raw = all.find((r) => r.id === table.id);
              if (raw?.kind !== "table" || raw.revision !== table.revision)
                throw Error("revision");
              const layout = checkLayout(
                table,
                detailLayoutSchema.parse({
                  ...draft,
                  collapsed: draft.collapsed.filter((n) => groups.includes(n)),
                }),
              );
              save(
                { ...raw, detailLayout: layout },
                { op: "command", label: tr("详情布局") },
              );
              done();
            } catch {
              warn(tr("无效的详情布局"));
            }
          }}
        >
          {tr("保存布局")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
function Related({
  table,
  row,
  field,
  navigate,
}: {
  table: SheetResource;
  row: Row;
  field: Field;
  navigate: (id: string) => void;
}) {
  const { items, open } = useContext(Workspace);
  const target = items.find(
    (r): r is SheetResource => r.id === field.targetTable && r.kind === "table",
  );
  if (!target) return null;
  const source = target.fields?.find((v) => v.id === field.inverse);
  const selected = new Set(
    source
      ? incomingIds(target, source, row.id)
      : ids(table.rows.find((v) => v.id === row.id)?.cells[field.id] ?? ""),
  );
  if (!selected.size) return null;
  const sheet = readSheet(target);
  const primary = primaryField(sheet);
  const fields = [
    primary,
    ...(sheet.fields ?? initialFields).filter(
      (f) => f.id !== primary.id && !["button", "attachment"].includes(f.type),
    ),
  ].slice(0, 5);
  const rows = calculate(sheet, items).filter((v) => selected.has(v.id));
  return (
    <div className="col-span-full overflow-x-auto border rounded-lg">
      <table
        aria-label={field.title + " " + tr("关联表格")}
        className="w-full text-left text-sm"
      >
        <thead>
          <tr>
            {fields.map((f) => (
              <th className="p-2 whitespace-nowrap" key={f.id}>
                {f.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr className="border-t" key={r.id}>
              {fields.map((f, i) => {
                const value = displayValue(f, r.cells[f.id] ?? "", items);
                return (
                  <td key={f.id} className="p-2 truncate max-w-56">
                    {i ? (
                      value
                    ) : (
                      <Button
                        variant="link"
                        onClick={() => {
                          if (target.id === table.id) navigate(r.id);
                          else {
                            sessionStorage.setItem(
                              prefix + "reminder-row:" + target.id,
                              r.id,
                            );
                            open(target);
                          }
                        }}
                      >
                        {value || tr("未命名记录")}
                      </Button>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function DetailFields({
  table,
  fields,
  row,
  navigate,
  render,
}: {
  table: SheetResource;
  fields: Field[];
  row: Row;
  navigate: (id: string) => void;
  render: (f: Field) => ReactNode;
}) {
  const layout = detailLayout(table);
  const [show, reveal] = useState(false);
  const groups = new Map<string, Field[]>([["", []]]);
  const pins: Field[] = [];
  let hidden = 0;
  const options = new Map(layout.fields.map((f) => [f.id, f]));
  for (const f of fields) {
    const opt = options.get(f.id);
    if (opt?.pinned) {
      pins.push(f);
      continue;
    }
    if (layout.hideEmpty && !row.cells[f.id] && f.type !== "button") {
      hidden++;
      if (!show) continue;
    }
    const section = opt?.section ?? "";
    if (!groups.has(section)) groups.set(section, []);
    groups.get(section)!.push(f);
  }
  function grid(list: Field[]) {
    return (
      <div
        className={
          "grid min-w-0 gap-3 " + (layout.columns === 2 ? "sm:grid-cols-2" : "")
        }
      >
        {list.map((f) => (
          <div
            key={f.id}
            className="grid min-w-0 grid-cols-[minmax(65px,105px)_minmax(0,1fr)] gap-2 items-center"
          >
            {render(f)}
            {options.get(f.id)?.related && (
              <Related table={table} row={row} field={f} navigate={navigate} />
            )}
          </div>
        ))}
      </div>
    );
  }
  return (
    <>
      {!!pins.length && (
        <div className="rounded-lg bg-muted p-3" aria-label={tr("置顶")}>
          {grid(pins)}
        </div>
      )}
      {Array.from(groups, ([name, list]) =>
        !list.length ? null : name ? (
          <details key={name} open={!layout.collapsed.includes(name)}>
            <summary className="cursor-pointer font-semibold mb-3">
              {name}
            </summary>
            {grid(list)}
          </details>
        ) : (
          <div key="">{grid(list)}</div>
        ),
      )}
      {!!hidden && (
        <Button variant="ghost" size="sm" onClick={() => reveal(!show)}>
          {tr(show ? "隐藏空值" : "显示空值")} · {hidden}
        </Button>
      )}
    </>
  );
}
