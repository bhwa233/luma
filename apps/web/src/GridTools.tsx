import { useState, type CSSProperties } from "react";
import type {
  Field,
  Resource,
  Row,
  TableView,
  Condition,
} from "@luma/contracts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Picker } from "./TableControls";
import { displayValue } from "./field-values";
import {
  ChevronDown,
  Columns3,
  Layers,
  Eye,
  EyeOff,
  GripVertical,
  Trash2,
  Pin,
  Plus,
  X,
  Check,
  Filter,
} from "lucide-react";
const ops = {
  contains: "包含",
  is: "等于",
  not: "不等于",
  gt: "大于",
  lt: "小于",
  empty: "为空",
  filled: "不为空",
};
type Props = { fields: Field[]; view: TableView; save: (v: TableView) => void };
const opts = (fields: Field[]) =>
  fields.map((f) => ({ value: f.id, label: f.title }));
const cmp = (a: string, b: string) =>
  a.localeCompare(b, "zh-CN", { numeric: true, sensitivity: "base" });
export function project(
  rows: Row[],
  fields: Field[],
  view: TableView,
  notes: Resource[],
  query: string,
) {
  const byId = new Map(fields.map((f) => [f.id, f]));
  function cell(r: Row, id: string) {
    const f = byId.get(id);
    return f ? displayValue(f, r.cells[id] ?? "", notes) : "";
  }
  function compare(a: string, b: string, id: string) {
    return byId.get(id)?.type === "number" ? Number(a) - Number(b) : cmp(a, b);
  }
  function matches(r: Row, c: Condition) {
    const a = cell(r, c.field),
      b = c.value;
    switch (c.op) {
      case "contains":
        return a.toLowerCase().includes(b.toLowerCase());
      case "is":
        return a === b;
      case "not":
        return a !== b;
      case "gt":
        return !!a && compare(a, b, c.field) > 0;
      case "lt":
        return !!a && compare(a, b, c.field) < 0;
      case "empty":
        return !r.cells[c.field];
      case "filled":
        return !!r.cells[c.field];
    }
  }
  const visible = rows.filter(
    (r) =>
      (!view.filter || r.cells.status === view.filter) &&
      (!query ||
        fields.some((f) =>
          cell(r, f.id).toLowerCase().includes(query.toLowerCase()),
        )) &&
      (!view.conditions?.length ||
        view.conditions[view.matchAny ? "some" : "every"]((c) =>
          matches(r, c),
        )),
  );
  const sorts = [
    ...(view.sorts ?? []),
    ...(view.sort ? [{ field: "due", desc: false }] : []),
  ];
  if (sorts.length)
    visible.sort((a, b) => {
      for (const { field, desc } of sorts) {
        const x = cell(a, field),
          y = cell(b, field);
        if (!x !== !y) return x ? -1 : 1;
        const d = compare(x, y, field);
        if (d) return desc ? -d : d;
      }
      return 0;
    });
  return visible.map((r) => ({
    ...r.cells,
    id: r.id,
    ...(view.group ? { __group: cell(r, view.group) || "未填写" } : {}),
  }));
}
export function Rules({
  fields,
  view,
  save,
  sort = false,
}: Props & { sort?: boolean }) {
  const conditions = view.conditions ?? [],
    sorts = view.sorts ?? [];
  const count = sort ? sorts.length : conditions.length;
  const rows = sort ? sorts : conditions;
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" size="sm" />}
        aria-pressed={!!count}
        aria-label={sort ? "多条件排序" : "多条件筛选"}
      >
        {sort ? <ChevronDown /> : <Filter />}
        {sort ? "" : "条件"}
        {count || ""}
      </PopoverTrigger>
      <PopoverContent
        aria-label={sort ? "排序规则" : "筛选条件"}
        align="end"
        className="w-[min(440px,94vw)] max-h-[70vh] overflow-auto p-3"
      >
        {sort ? (
          <strong>依次按以下字段排序</strong>
        ) : (
          <Picker
            label="匹配方式"
            value={view.matchAny ? "any" : "all"}
            options={[
              { value: "all", label: "满足所有条件" },
              { value: "any", label: "满足任一条件" },
            ]}
            change={(v) => save({ ...view, matchAny: v === "any" })}
          />
        )}
        {rows.map((r, i) => {
          function update(p: Partial<Condition> & { desc?: boolean }) {
            save(
              sort
                ? {
                    ...view,
                    sorts: sorts.map((e, j) => (j === i ? { ...e, ...p } : e)),
                  }
                : {
                    ...view,
                    conditions: conditions.map((e, j) =>
                      j === i ? { ...e, ...p } : e,
                    ),
                  },
            );
          }
          return (
            <div className="flex gap-1 items-center" key={i}>
              <Picker
                label={"条件字段 " + (i + 1)}
                value={r.field}
                options={opts(fields)}
                change={(field) => update({ field })}
              />
              {"desc" in r ? (
                <Picker
                  label="排序方向"
                  value={r.desc ? "desc" : "asc"}
                  options={[
                    { value: "asc", label: "升序" },
                    { value: "desc", label: "降序" },
                  ]}
                  change={(v) => update({ desc: v === "desc" })}
                />
              ) : (
                <>
                  <Picker
                    label="匹配运算"
                    value={r.op}
                    options={Object.entries(ops).map(([value, label]) => ({
                      value,
                      label,
                    }))}
                    change={(v) => update({ op: v as Condition["op"] })}
                  />
                  {!["empty", "filled"].includes(r.op) && (
                    <Input
                      aria-label={"条件值 " + (i + 1)}
                      value={r.value}
                      onChange={(e) => update({ value: e.target.value })}
                    />
                  )}
                </>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="移除条件"
                onClick={() =>
                  save(
                    sort
                      ? { ...view, sorts: sorts.filter((x) => x !== r) }
                      : {
                          ...view,
                          conditions: conditions.filter((x) => x !== r),
                        },
                  )
                }
              >
                <X />
              </Button>
            </div>
          );
        })}
        <div className="flex justify-between">
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              save(
                sort
                  ? {
                      ...view,
                      sorts: [...sorts, { field: fields[0].id, desc: false }],
                    }
                  : {
                      ...view,
                      conditions: [
                        ...conditions,
                        { field: fields[0].id, op: "contains", value: "" },
                      ],
                    },
              )
            }
          >
            <Plus />
            {sort ? "添加排序" : "添加条件"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              save(
                sort
                  ? { ...view, sorts: [], sort: false }
                  : { ...view, conditions: [], filter: "" },
              )
            }
          >
            清空
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
export function ColumnTools({
  fields,
  view,
  save,
  remove,
  mode,
  setMode,
}: Props & {
  mode: string;
  setMode: (v: string) => void;
  remove: (id: string) => void;
}) {
  const [deleting, set] = useState("");
  const hidden = view.hidden ?? [];
  const visible = fields.filter((f) => !hidden.includes(f.id));
  function move(id: string, to: number) {
    const order = fields.map((f) => f.id);
    const index = order.indexOf(id);
    if (index < 0 || to < 0 || to >= order.length) return;
    order.splice(index, 1);
    order.splice(to, 0, id);
    save({ ...view, order });
  }
  return (
    <>
      <Popover>
        <PopoverTrigger
          render={<Button variant="ghost" size="sm" />}
          aria-pressed={!!view.group}
        >
          <Layers />
          分组
        </PopoverTrigger>
        <PopoverContent align="end">
          <Picker
            label="分组字段"
            options={[{ value: "", label: "不分组" }, ...opts(fields)]}
            value={view.group ?? ""}
            change={(group) => save({ ...view, group })}
          />
        </PopoverContent>
      </Popover>
      <Popover onOpenChange={() => set("")}>
        <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
          <Columns3 />
          列配置
        </PopoverTrigger>
        <PopoverContent
          align="end"
          aria-label="列配置"
          className="max-h-[70vh] overflow-y-auto"
        >
          <small>行详情模式</small>
          <Picker
            label="行详情模式"
            value={mode}
            options={[
              { value: "off", label: "关闭" },
              { value: "on_demand", label: "按需创建" },
              { value: "auto", label: "自动创建" },
            ]}
            change={setMode}
          />
          {fields.map((f, i) => {
            const show = !hidden.includes(f.id);
            const n = visible.indexOf(f) + 1;
            return (
              <div
                key={f.id}
                className="flex gap-1 items-center"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  move(e.dataTransfer.getData("application/x-field"), i);
                }}
              >
                <Button
                  size="icon-xs"
                  variant="ghost"
                  draggable
                  aria-label={"移动" + f.title}
                  onDragStart={(e) =>
                    e.dataTransfer.setData("application/x-field", f.id)
                  }
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                      e.preventDefault();
                      move(f.id, i + (e.key === "ArrowUp" ? -1 : 1));
                    }
                  }}
                >
                  <GripVertical />
                </Button>
                <span className="flex-1 truncate">{f.title}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-pressed={!!n && n <= (view.frozen ?? 0)}
                  disabled={!show || n === visible.length}
                  aria-label={"冻结至" + f.title}
                  onClick={() =>
                    save({ ...view, frozen: view.frozen === n ? 0 : n })
                  }
                >
                  <Pin />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={(show ? "隐藏" : "显示") + f.title}
                  disabled={show && visible.length === 1}
                  onClick={() =>
                    save({
                      ...view,
                      hidden: show
                        ? [...hidden, f.id]
                        : hidden.filter((x) => x !== f.id),
                    })
                  }
                >
                  {show ? <Eye /> : <EyeOff />}
                </Button>
                {f.id !== "task" && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={"删除字段" + f.title}
                    onClick={() => set(f.id)}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            );
          })}
          {deleting && (
            <div className="border-t border-border pt-2 grid gap-2">
              <p>
                将删除「{fields.find((f) => f.id === deleting)?.title}
                」及整列数据，影响所有视图。
              </p>
              <Button
                onClick={() => {
                  remove(deleting);
                  set("");
                }}
              >
                确认删除字段
              </Button>
              <Button variant="ghost" onClick={() => set("")}>
                取消
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </>
  );
}
export function Multi({
  field,
  value,
  anchor,
  save,
  close,
}: {
  field: Field;
  value: string;
  anchor: CSSProperties;
  save: (v: string) => void;
  close: () => void;
}) {
  const [values, set] = useState(value ? value.split("，") : []);
  return (
    <Popover
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <PopoverTrigger
        className="absolute opacity-0"
        style={anchor}
        aria-label={field.title}
      />
      <PopoverContent
        align="start"
        className="w-52 max-h-[65vh] overflow-auto gap-1"
      >
        {field.options?.map((o) => (
          <Button
            variant="ghost"
            className="justify-between"
            aria-pressed={values.includes(o)}
            key={o}
            onClick={() =>
              set(
                values.includes(o)
                  ? values.filter((x) => x !== o)
                  : [...values, o],
              )
            }
          >
            {o}
            {values.includes(o) && <Check />}
          </Button>
        ))}
        <Button
          onClick={() => {
            save(values.join("，"));
            close();
          }}
        >
          完成
        </Button>
      </PopoverContent>
    </Popover>
  );
}
