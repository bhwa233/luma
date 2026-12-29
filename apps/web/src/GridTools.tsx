import { WidthSettings } from "./ColumnSizing";
import type { WidthAction } from "./column-widths";
import { tr } from "./i18n";
import { useState } from "react";
import {
  frozenColumns,
  type Field,
  type TableView,
  type Condition,
} from "@luma/contracts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Picker } from "./TableControls";

import {
  ChevronDown,
  ArrowDownUp,
  SlidersHorizontal,
  Layers,
  Eye,
  EyeOff,
  GripVertical,
  Trash2,
  PanelLeft,
  PanelRight,
  Plus,
  X,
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
  showSortLabel = false,
  secondary = false,
  label,
}: Props & { label?: string; secondary?: boolean; sort?: boolean; showSortLabel?: boolean }) {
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
          label ??
          (sort
            ? tr("多条件排序")
            : secondary
              ? tr("条件组二")
              : tr("多条件筛选"))
        }
      >
        {showSortLabel ? <ArrowDownUp /> : sort ? <ChevronDown /> : <Filter />}
        {label ? (
          <span className="hidden md:inline">{label}</span>
        ) : sort ? (
          showSortLabel ? tr("排序") : ""
        ) : secondary ? (
          tr("条件组二")
        ) : (
          tr("条件")
        )}
        {count || ""}
      </PopoverTrigger>
      <PopoverContent
        aria-label={sort ? tr("排序规则") : tr("筛选条件")}
        align="end"
        className="view-options w-[min(480px,94vw)] max-h-[70vh] overflow-auto p-3"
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
  resize,
  fields,
  visible,
  view,
  save,
  remove,
  primary,
  changePrimary,
  mode,
  setMode,
}: Props & {
  visible: Field[];
  resize?: (mode: WidthAction) => void;
  mode: string;
  setMode: (v: string) => void;
  primary: string;
  changePrimary: (id: string) => void;
  remove: (id: string) => void;
}) {
  const [deleting, set] = useState("");
  const hidden = view.hidden ?? [];
  const { frozenColCount: left, rightFrozenColCount: right } = frozenColumns(
    view,
    visible.length,
  );
  const fixed = view.locked || view.readOnly;
  const pinStyle =
    "aria-pressed:bg-[var(--blue)]/10 aria-pressed:text-[var(--blue)] text-muted-foreground";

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
      <div className="tool-divider" />
      <Popover onOpenChange={() => set("")}>
        <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
          <SlidersHorizontal />
          {tr("视图设置")}
        </PopoverTrigger>
        <PopoverContent
          align="end"
          aria-label={tr("视图设置")}
          className="view-options w-80 max-w-[calc(100vw-24px)] max-h-[70vh] overflow-y-auto"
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
          <RowHeight auto view={view} save={save} />
          {!!view.rowHeights && Object.keys(view.rowHeights).length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => save({ ...view, rowHeights: undefined })}
            >
              {tr("恢复默认行高")}
            </Button>
          )}
          {resize && <WidthSettings resize={resize} />}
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
          <div className="flex gap-4 border-t border-border text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <PanelLeft size={13} />
              {tr("左侧冻结")}
            </span>
            <span className="flex items-center gap-1">
              <PanelRight size={13} />
              {tr("右侧冻结")}
            </span>
          </div>
          {fields.map((f, i) => {
            const show = !hidden.includes(f.id);
            const n = visible.findIndex((x) => x.id === f.id) + 1;
            const end = visible.length - n + 1;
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
                  className={pinStyle}
                  aria-pressed={!!n && n <= left}
                  disabled={fixed || !n || n + right >= visible.length}
                  aria-label={tr("冻结至") + f.title}
                  title={tr("冻结至") + f.title}
                  onClick={() => save({ ...view, frozen: left === n ? 0 : n })}
                >
                  <PanelLeft />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className={pinStyle}
                  aria-pressed={!!n && end <= right}
                  disabled={fixed || !n || end + left >= visible.length}
                  aria-label={tr("从右冻结到") + f.title}
                  title={tr("从右冻结到") + f.title}
                  onClick={() =>
                    save({
                      ...view,
                      rightFrozenColCount: right === end ? 0 : end,
                    })
                  }
                >
                  <PanelRight />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={(show ? tr("隐藏") : tr("显示")) + f.title}
                  disabled={show && !!n && visible.length === 1}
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
                {f.id === primary ? (
                  <span aria-hidden="true" className="size-6 shrink-0" />
                ) : (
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

export function RowHeight({
  view,
  save,
  auto,
}: Pick<Props, "view" | "save"> & { auto?: boolean }) {
  return (
    <>
      <small>{tr("行高")}</small>
      <Picker
        label={tr("行高")}
        value={auto && view.autoRowHeight ? "auto" : String(view.height ?? 42)}
        change={(height) =>
          save(
            height === "auto"
              ? { ...view, autoRowHeight: true }
              : { ...view, autoRowHeight: undefined, height: Number(height) },
          )
        }
        options={[
          [32, 42, 72, 108].map((n, i) => ({
            value: String(n),
            label: tr(["紧凑", "默认行高", "宽松", "超高"][i]),
          })),
          auto ? [{ value: "auto", label: tr("自适应内容") }] : [],
        ].flat()}
      />
    </>
  );
}
