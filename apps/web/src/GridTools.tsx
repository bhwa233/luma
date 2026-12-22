import { tr } from "./i18n";
import { useState, type CSSProperties } from "react";
import type { Field, TableView, Condition } from "@luma/contracts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Picker } from "./TableControls";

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
  contains: tr("包含"),
  today: tr("今天"),
  week: tr("本周"),
  month: tr("本月"),
  hasAny: tr("包含任一选项"),
  is: tr("等于"),
  not: tr("不等于"),
  gt: tr("大于"),
  lt: tr("小于"),
  empty: tr("为空"),
  filled: tr("不为空"),
};
type Props = { fields: Field[]; view: TableView; save: (v: TableView) => void };
const opts = (fields: Field[]) =>
  fields.map((f) => ({ value: f.id, label: f.title }));
export { project } from "./projection";
export function Rules({
  fields,
  view,
  save,
  sort = false,
  secondary = false,
}: Props & { secondary?: boolean; sort?: boolean }) {
  const conditions = view.conditions ?? [],
    sorts = view.sorts ?? [];
  const count = sort ? sorts.length : conditions.length;
  const rows = sort ? sorts : conditions;
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" size="sm" />}
        aria-pressed={!!count}
        aria-label={
          sort
            ? tr("多条件排序")
            : secondary
              ? tr("条件组二")
              : tr("多条件筛选")
        }
      >
        {sort ? <ChevronDown /> : <Filter />}
        {sort ? "" : secondary ? tr("条件组二") : tr("条件")}
        {count || ""}
      </PopoverTrigger>
      <PopoverContent
        aria-label={sort ? tr("排序规则") : tr("筛选条件")}
        align="end"
        className="w-[min(440px,94vw)] max-h-[70vh] overflow-auto p-3"
      >
        {sort ? (
          <strong>{tr("依次按以下字段排序")}</strong>
        ) : (
          <Picker
            label={tr("匹配方式")}
            value={view.matchAny ? "any" : "all"}
            options={[
              { value: "all", label: tr("满足所有条件") },
              { value: "any", label: tr("满足任一条件") },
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
                label={tr("条件字段 ") + (i + 1)}
                value={r.field}
                options={opts(fields)}
                change={(field) =>
                  update(
                    "desc" in r
                      ? { field }
                      : { field, op: "contains", value: "" },
                  )
                }
              />
              {"desc" in r ? (
                <Picker
                  label={tr("排序方向")}
                  value={r.desc ? "desc" : "asc"}
                  options={[
                    { value: "asc", label: tr("升序") },
                    { value: "desc", label: tr("降序") },
                  ]}
                  change={(v) => update({ desc: v === "desc" })}
                />
              ) : (
                <>
                  <Picker
                    label={tr("匹配运算")}
                    value={r.op}
                    options={Object.entries(ops)
                      .filter(([op]) => {
                        const type = fields.find((f) => f.id === r.field)?.type;
                        return ["today", "week", "month"].includes(op)
                          ? type === "date"
                          : op === "hasAny"
                            ? type === "multi"
                            : true;
                      })
                      .map(([value, label]) => ({
                        value,
                        label,
                      }))}
                    change={(v) => update({ op: v as Condition["op"] })}
                  />
                  {!["empty", "filled", "today", "week", "month"].includes(
                    r.op,
                  ) && (
                    <Input
                      aria-label={tr("条件值 ") + (i + 1)}
                      value={r.value}
                      onChange={(e) => update({ value: e.target.value })}
                    />
                  )}
                </>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tr("移除条件")}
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
            {sort ? tr("添加排序") : tr("添加条件")}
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
            {tr("清空")}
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
  primary,
  changePrimary,
  mode,
  setMode,
}: Props & {
  mode: string;
  setMode: (v: string) => void;
  primary: string;
  changePrimary: (id: string) => void;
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
          {tr("分组")}
        </PopoverTrigger>
        <PopoverContent align="end">
          <Picker
            label={tr("分组字段")}
            options={[{ value: "", label: tr("不分组") }, ...opts(fields)]}
            value={view.group ?? ""}
            change={(group) => save({ ...view, group, subgroup: "" })}
          />
          {view.group && (
            <Picker
              label={tr("二级分组")}
              options={[
                { value: "", label: tr("无二级分组") },
                ...opts(fields.filter((f) => f.id !== view.group)),
              ]}
              value={view.subgroup ?? ""}
              change={(subgroup) => save({ ...view, subgroup })}
            />
          )}
        </PopoverContent>
      </Popover>
      <Popover onOpenChange={() => set("")}>
        <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
          <Columns3 />
          {tr("列配置")}
        </PopoverTrigger>
        <PopoverContent
          align="end"
          aria-label={tr("列配置")}
          className="max-h-[70vh] overflow-y-auto"
        >
          <small>{tr("主字段")}</small>
          <Picker
            label={tr("主字段")}
            value={primary}
            options={opts(
              fields.filter((f) =>
                ["text", "url", "date", "number", "choice"].includes(f.type),
              ),
            )}
            change={changePrimary}
          />
          <small>{tr("行高")}</small>
          <Picker
            label={tr("行高")}
            value={String(view.height ?? 42)}
            change={(height) => save({ ...view, height: Number(height) })}
            options={[32, 42, 72, 108].map((n, i) => ({
              value: String(n),
              label: tr(["紧凑", "默认行高", "宽松", "超高"][i]),
            }))}
          />
          <small>{tr("行详情模式")}</small>
          <Picker
            label={tr("行详情模式")}
            value={mode}
            options={[
              { value: "off", label: tr("关闭") },
              { value: "on_demand", label: tr("按需创建") },
              { value: "auto", label: tr("自动创建") },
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
                  aria-label={tr("移动") + f.title}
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
                  aria-label={tr("冻结至") + f.title}
                  onClick={() =>
                    save({ ...view, frozen: view.frozen === n ? 0 : n })
                  }
                >
                  <Pin />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={(show ? tr("隐藏") : tr("显示")) + f.title}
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
                {f.id !== primary && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={tr("删除字段") + f.title}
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
                {tr("将删除「")}
                {fields.find((f) => f.id === deleting)?.title}
                {tr("」及整列数据，影响所有视图。")}
              </p>
              <Button
                onClick={() => {
                  remove(deleting);
                  set("");
                }}
              >
                {tr("确认删除字段")}
              </Button>
              <Button variant="ghost" onClick={() => set("")}>
                {tr("取消")}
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
          {tr("完成")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
