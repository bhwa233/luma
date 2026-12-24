import { useState } from "react";
import {
  Palette,
  Lock,
  Eye,
  Plus,
  ArrowUp,
  ArrowDown,
  Trash2,
  ChevronRight,
  ChevronDown,
  Check,
} from "lucide-react";
import type { TableView, Field, HighlightRule } from "@luma/contracts";
import { tr } from "./i18n";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Picker } from "./TableControls";
import { ToggleRow } from "./FieldSettings";
import { Rules } from "./GridTools";

type Props = { view: TableView; fields: Field[]; save: (v: TableView) => void };
export function ViewStyle({ view, fields, save }: Props) {
  const numeric = fields.filter((f) => f.type === "number");
  const rules = view.highlights ?? [],
    groups = view.columnGroups ?? [];
  const [name, setName] = useState(""),
    [picked, pick] = useState<string[]>([]);
  const [drag, start] = useState(-1);
  const locked = view.locked || view.readOnly;
  function patch(i: number, delta: Partial<HighlightRule>) {
    save({
      ...view,
      highlights: rules.map((r, j) => (i === j ? { ...r, ...delta } : r)),
    });
  }
  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= rules.length) return;
    const list = rules.slice();
    list.splice(to, 0, ...list.splice(from, 1));
    save({ ...view, highlights: list });
  }
  const colors = [
    document.documentElement.dataset.accent ?? "#8B5CF6",
    "#22a65a",
    "#ef5350",
    "#f59e0b",
    "#3b82f6",
    "#ec4899",
    "#909399",
  ];
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label={tr("视图样式")}
        title={tr("视图样式")}
      >
        {view.readOnly ? <Eye /> : locked ? <Lock /> : <Palette />}
      </PopoverTrigger>
      <PopoverContent
        className="w-[min(360px,94vw)] max-h-[min(76dvh,var(--available-height))] overflow-auto"
        align="end"
      >
        <strong className="px-2">{tr("视图样式")}</strong>
        <div>
          <ToggleRow
            label={tr("锁定视图")}
            on={!!view.locked}
            disabled={view.readOnly}
            toggle={() => save({ ...view, locked: !view.locked })}
          />
          <ToggleRow
            label={tr("只读视图")}
            on={!!view.readOnly}
            toggle={() => save({ ...view, readOnly: !view.readOnly })}
          />
        </div>
        {locked ? (
          <small className="px-2 text-muted-foreground">
            {tr("解除限制后可编辑当前视图配置")}
          </small>
        ) : (
          <>
            {(!view.layout || view.layout === "grid") && (
              <div className="grid gap-2 border-t border-border pt-2">
                <ToggleRow
                  label={tr("树形记录")}
                  disabled={!!view.group}
                  on={!!view.tree && !view.group}
                  toggle={() => save({ ...view, tree: !view.tree })}
                />
                {view.group ? (
                  <small>{tr("取消分组后可使用树形记录")}</small>
                ) : (
                  view.tree && (
                    <>
                      <small>
                        {tr(
                          "拖动行号到另一行可设置父记录。汇总仅计算末级记录。",
                        )}
                      </small>
                      <Picker
                        label={tr("子记录汇总")}
                        options={[
                          { value: "", label: tr("子记录数") },
                          ...fields
                            .filter(
                              (f) =>
                                f.type === "number" || f.type === "formula",
                            )
                            .map((f) => ({ value: f.id, label: f.title })),
                        ]}
                        value={view.treeMetric ?? ""}
                        change={(id) =>
                          save({ ...view, treeMetric: id || undefined })
                        }
                      />
                      {view.treeMetric && (
                        <ToggleRow
                          label={tr("计算平均值")}
                          disabled={false}
                          on={!!view.treeAverage}
                          toggle={() =>
                            save({ ...view, treeAverage: !view.treeAverage })
                          }
                        />
                      )}
                    </>
                  )
                )}
              </div>
            )}
            <div className="border-t border-border pt-2 flex items-center justify-between">
              <strong>{tr("条件格式")}</strong>
              <Button
                variant="ghost"
                size="sm"
                disabled={rules.length >= 50}
                onClick={() =>
                  save({
                    ...view,
                    highlights: [
                      ...rules,
                      {
                        conditions: [
                          { field: fields[0].id, op: "filled", value: "" },
                        ],
                        color: colors[rules.length % colors.length],
                      },
                    ],
                  })
                }
              >
                <Plus />
                {tr("添加规则")}
              </Button>
            </div>
            {rules.map((r, i) => (
              <div
                className="grid gap-2 border border-border rounded-lg p-2"
                key={i}
                draggable
                onDragStart={() => start(i)}
                onDragEnd={() => start(-1)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  move(drag, i);
                }}
              >
                <div className="flex items-center gap-1">
                  <Rules
                    fields={fields}
                    view={{
                      ...view,
                      conditions: r.conditions,
                      matchAny: r.any,
                    }}
                    save={(v) => {
                      if (v.conditions?.length)
                        patch(i, { conditions: v.conditions, any: v.matchAny });
                    }}
                    label={tr("条件")}
                  />
                  <div className="flex-1" />
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    disabled={!i}
                    aria-label={tr("上移")}
                    onClick={() => move(i, i - 1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    disabled={i === rules.length - 1}
                    aria-label={tr("下移")}
                    onClick={() => move(i, i + 1)}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={tr("删除规则")}
                    onClick={() =>
                      save({
                        ...view,
                        highlights: rules.filter((x) => x !== r),
                      })
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Picker
                    label={tr("着色方式")}
                    value={r.mode ?? "background"}
                    options={[
                      { value: "background", label: tr("背景色") },
                      { value: "text", label: tr("文字颜色") },
                      ...(numeric.length
                        ? [{ value: "scale", label: tr("色阶") }]
                        : []),
                    ]}
                    change={(mode) =>
                      patch(
                        i,
                        mode === "scale"
                          ? {
                              mode,
                              target:
                                numeric.find((f) => f.id === r.target)?.id ??
                                numeric[0].id,
                            }
                          : { mode: mode === "text" ? "text" : "background" },
                      )
                    }
                  />
                  <Picker
                    label={tr("着色范围")}
                    value={r.target ?? ""}
                    options={[
                      ...(r.mode === "scale"
                        ? []
                        : [{ value: "", label: tr("整行") }]),
                      ...(r.mode === "scale" ? numeric : fields).map((f) => ({
                        value: f.id,
                        label: f.title,
                      })),
                    ]}
                    change={(target) =>
                      patch(i, { target: target || undefined })
                    }
                  />
                </div>
                <div className="flex flex-wrap justify-between gap-1">
                  {colors.map((color) => (
                    <Button
                      key={color}
                      aria-label={color}
                      aria-pressed={color === r.color}
                      className="rounded-full text-white"
                      variant="ghost"
                      size="icon-xs"
                      style={{ background: color }}
                      onClick={() => patch(i, { color })}
                    >
                      {color === r.color && <Check />}
                    </Button>
                  ))}
                </div>
                {r.mode === "scale" && (
                  <>
                    <div
                      aria-hidden
                      className="h-2 rounded-full"
                      style={{
                        backgroundImage:
                          "linear-gradient(to right," +
                          r.color +
                          "14," +
                          r.color +
                          "66)",
                      }}
                    />
                    <small className="text-muted-foreground">
                      {tr("按当前筛选结果从低到高着色")}
                    </small>
                  </>
                )}
              </div>
            ))}
            <strong className="pt-2 border-t border-border">
              {tr("列分组")}
            </strong>
            {groups.map((g, i) => (
              <div key={i} className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="flex-1 justify-start"
                  onClick={() =>
                    save({
                      ...view,
                      columnGroups: groups.map((x) =>
                        x === g ? { ...x, collapsed: !x.collapsed } : x,
                      ),
                    })
                  }
                >
                  {g.collapsed ? <ChevronRight /> : <ChevronDown />}
                  {g.title} ({g.fields.length})
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={tr("移除分组")}
                  onClick={() =>
                    save({
                      ...view,
                      columnGroups: groups.filter((x) => x !== g),
                    })
                  }
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Input
              placeholder={tr("分组名称")}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="flex flex-wrap gap-1">
              {fields
                .filter((f) => !groups.some((g) => g.fields.includes(f.id)))
                .map((f) => (
                  <Button
                    key={f.id}
                    variant={picked.includes(f.id) ? "default" : "outline"}
                    size="xs"
                    aria-pressed={picked.includes(f.id)}
                    onClick={() =>
                      pick(
                        picked.includes(f.id)
                          ? picked.filter((id) => id !== f.id)
                          : [...picked, f.id],
                      )
                    }
                  >
                    {f.title}
                  </Button>
                ))}
            </div>
            <Button
              size="sm"
              disabled={!name.trim() || !picked.length || groups.length >= 100}
              onClick={() => {
                save({
                  ...view,
                  columnGroups: [
                    ...groups,
                    { title: name.trim(), fields: picked, collapsed: false },
                  ],
                });
                setName("");
                pick([]);
              }}
            >
              {tr("创建列分组")}
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
