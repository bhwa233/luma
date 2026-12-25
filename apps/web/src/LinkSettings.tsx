import { useMemo, useState, type ReactNode } from "react";
import {
  mapData,
  compileLinks,
  linkageSchema,
  mapPoints,
  readSheet,
  initialFields,
  type Block,
  type Linkage,
  type LinkRule,
  type LinkSource,
  type Resource,
  type TableView,
} from "@luma/contracts";
import { ArrowRight, Trash2 } from "lucide-react";
import { LinkScope } from "./link-runtime";
import { BoardSelect } from "./BoardSelect";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { Switch } from "./ui/switch";

export function sourcesFor(doc: Block, items: Resource[]) {
  const sources: LinkSource[] = [];
  const lookup = new Map(items.map((r) => [r.id, r]));
  function walk(node: Block) {
    const a = node.attrs;
    if (node.type === "placeMap") {
      const parsed = mapData.safeParse(a);
      if (parsed.success) {
        const { block_id: id, title, places } = parsed.data;
        sources.push({
          id,
          title,
          table: "place:" + id,
          kind: "map",
          fields: [
            { id: "name", title: "地点名称" },
            { id: "address", title: "地址" },
          ],
          rows: places.map((p) => ({
            id: p.id,
            cells: { name: p.name, address: p.address },
          })),
          numbers: places.map((_, i) => i + 1),
        });
      }
    }
    if (node.type === "resourceEmbed" && typeof a?.block_id === "string") {
      const id = a.block_id;
      const raw = lookup.get(String(a.target));
      if (raw?.kind === "table") {
        const table = readSheet(raw);
        const view =
          (a.localView as TableView | undefined) ??
          (a.view
            ? table.views?.find((v) => v.id === a.view)
            : table.views?.[0]);
        let numbers: number[] | undefined;
        if (!a.record && view?.layout === "map") {
          try {
            const numbered = new Map(
              mapPoints(table, view).map((p, i) => [p.id, i + 1]),
            );
            numbers = table.rows.map((r) => numbered.get(r.id) ?? 0);
          } catch {
            return;
          }
        }
        sources.push({
          id,
          kind: a.record ? "record" : (view?.layout ?? "grid"),
          table: raw.id,
          title:
            raw.title +
            " · " +
            (a.record
              ? "记录"
              : view?.layout === "map"
                ? "地图"
                : (view?.title ?? "默认视图")),
          fields: table.fields ?? initialFields,
          rows: a.record
            ? table.rows.filter((r) => r.id === a.record)
            : table.rows,
          numbers,
        });
      } else if (raw || a.asset)
        sources.push({
          id,
          kind: "reference",
          table: id,
          title: raw?.title ?? String(a.title || "附件"),
          fields: [],
          rows: [],
        });
    }
    node.content?.forEach(walk);
  }
  walk(doc);
  return sources;
}
export function LinkedPage({
  page,
  items,
  children,
}: {
  page: Extract<Resource, { kind: "note" }>;
  items: Resource[];
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({
      bus: new EventTarget(),
      ports: compileLinks(sourcesFor(page.doc, items), page.pageStyle?.linkage),
    }),
    [page, items],
  );
  return <LinkScope.Provider value={value}>{children}</LinkScope.Provider>;
}
type Endpoint = Pick<LinkSource, "id" | "title" | "table" | "fields" | "kind">;
export function LinkSettings({
  sources,
  value,
  save,
  board = false,
}: {
  sources: Endpoint[];
  value?: Linkage;
  save: (l: Linkage) => void;
  board?: boolean;
}) {
  const [open, show] = useState(false),
    [draft, set] = useState<Linkage>({ mode: "auto", rules: [] });
  if (sources.length < 2 && !value) return null;
  const { rules, mode } = draft;
  const options = sources.map((s, i) => ({
    value: s.id,
    label: i + 1 + ". " + s.title,
  }));
  function update(i: number, patch: Partial<LinkRule>) {
    set({
      ...draft,
      rules: rules.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    });
  }
  function add() {
    const [a, b] = sources;
    set({
      ...draft,
      rules: [
        ...rules,
        {
          source: a.id,
          target: b.id,
          both: true,
          scroll: true,
          action:
            a.table === b.table ? (board ? "filter" : "select") : "navigate",
        },
      ],
    });
  }
  const result = linkageSchema.safeParse(draft);
  const valid =
    result.success &&
    rules.every((r) => {
      const a = sources.find((s) => s.id === r.source),
        b = sources.find((s) => s.id === r.target);
      return (
        a &&
        b &&
        (r.sourceField
          ? a.fields.some((f) => f.id === r.sourceField) &&
            b.fields.some((f) => f.id === r.targetField)
          : a.table === b.table || r.action === "navigate")
      );
    });
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          set(value ?? { mode: "auto", rules: [] });
          show(true);
        }}
      >
        组件联动
      </Button>
      <Dialog open={open} onOpenChange={show}>
        <DialogContent className="max-h-[85dvh] overflow-auto sm:max-w-xl">
          <DialogTitle>组件联动设置</DialogTitle>
          <Tabs
            value={mode}
            onValueChange={(v) => set({ ...draft, mode: v as Linkage["mode"] })}
          >
            <TabsList className="w-full">
              <TabsTrigger value="auto">智能联动</TabsTrigger>
              <TabsTrigger value="custom">自定义</TabsTrigger>
              <TabsTrigger value="off">不联动</TabsTrigger>
            </TabsList>
          </Tabs>
          {mode !== "custom" ? (
            <p className="text-muted-foreground text-sm">
              {mode === "auto"
                ? "同一数据源的组件自动联动，按记录匹配。"
                : "各组件独立操作。"}
            </p>
          ) : (
            <>
              {rules.map((r, i) => {
                const a = sources.find((s) => s.id === r.source),
                  b = sources.find((s) => s.id === r.target);
                const fieldOptions = (s?: Endpoint) =>
                  s?.fields.map((f) => ({ value: f.id, label: f.title })) ?? [];
                return (
                  <section
                    key={i}
                    className="grid gap-3 p-3 rounded-lg border border-border text-xs"
                  >
                    <div className="grid grid-cols-[1fr_auto_1fr_auto] items-center gap-1">
                      <BoardSelect
                        label="来源组件"
                        options={options}
                        value={r.source}
                        change={(source) =>
                          update(i, {
                            source,
                            sourceField: undefined,
                            targetField: undefined,
                          })
                        }
                      />
                      <ArrowRight size={14} />
                      <BoardSelect
                        label="目标组件"
                        options={options}
                        value={r.target}
                        change={(target) =>
                          update(i, {
                            target,
                            sourceField: undefined,
                            targetField: undefined,
                          })
                        }
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="删除规则"
                        onClick={() =>
                          set({ ...draft, rules: rules.filter((x) => x !== r) })
                        }
                      >
                        <Trash2 />
                      </Button>
                    </div>
                    <div className="flex gap-3 flex-wrap items-center">
                      <span>触发条件 · 点击或选择</span>
                      <BoardSelect
                        label="执行动作"
                        value={r.action}
                        options={[
                          { value: "select", label: "高亮并定位记录" },
                          { value: "filter", label: "筛选关联记录" },
                          { value: "navigate", label: "跳转到组件" },
                        ]}
                        change={(v) =>
                          update(i, {
                            action: v as LinkRule["action"],
                            sourceField: undefined,
                            targetField: undefined,
                          })
                        }
                      />
                    </div>
                    {!board && r.action !== "navigate" && (
                      <div className="grid grid-cols-2 gap-2">
                        <BoardSelect
                          label="来源字段"
                          value={r.sourceField ?? ""}
                          options={[
                            { value: "", label: "记录 ID" },
                            ...fieldOptions(a),
                          ]}
                          change={(v) =>
                            update(i, {
                              sourceField: v || undefined,
                              targetField: v ? b?.fields[0]?.id : undefined,
                            })
                          }
                        />
                        {r.sourceField && (
                          <BoardSelect
                            label="匹配目标字段"
                            value={r.targetField ?? ""}
                            options={fieldOptions(b)}
                            change={(targetField) => update(i, { targetField })}
                          />
                        )}
                      </div>
                    )}
                    <div className="flex gap-4 flex-wrap border-t border-border pt-2">
                      <label className="flex gap-2 items-center">
                        <Switch
                          checked={r.both}
                          onCheckedChange={(both) => update(i, { both })}
                        />
                        双向联动
                      </label>
                      <label className="flex gap-2 items-center">
                        <Switch
                          checked={r.scroll}
                          disabled={r.action === "navigate"}
                          onCheckedChange={(scroll) => update(i, { scroll })}
                        />
                        自动滚动至选项
                      </label>
                    </div>
                  </section>
                );
              })}
              <Button
                variant="outline"
                className="border-dashed"
                disabled={sources.length < 2 || rules.length >= 64}
                onClick={add}
              >
                ＋ 新增规则
              </Button>
              {!valid && (
                <small role="status">
                  请检查来源和目标，避免重复。跨表联动需选择匹配字段。
                </small>
              )}
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => show(false)}>
              取消
            </Button>
            <Button
              disabled={mode === "custom" && !valid}
              onClick={() => {
                save(mode === "custom" ? draft : { mode, rules: [] });
                show(false);
              }}
            >
              保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
