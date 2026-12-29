import {
  operationNames,
  cellText,
  initialFields,
  primaryField,
  type Field,
  type Resource,
  type TableView,
} from "@luma/contracts";
type Sheet = Extract<Resource, { kind: "table" }>;
type Translate = (key: string) => string;
const sensitive =
  /密码|口令|密钥|秘钥|令牌|凭据|验证码|账号|password|passwd|secret|token|credential|(?:^|[^a-z])key(?:$|[^a-z])|api[_ -]?key|privatekey/i;
const opaque = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const changed = (a: unknown, b: unknown) =>
  JSON.stringify(a) !== JSON.stringify(b);
const join = (...parts: string[]) => parts.filter(Boolean).join(" · ");

export function historySummary(summary: string, tr: Translate) {
  return tr(
    Object.hasOwn(operationNames, summary)
      ? operationNames[summary as keyof typeof operationNames]
      : summary,
  );
}

export function historyMask(titles: string[], ...groups: Field[][]) {
  const shield = titles.some((title) => sensitive.test(title));
  const keys = new Set(
    groups
      .flat()
      .filter((f) => sensitive.test(f.title + " " + f.id))
      .map((f) => f.id),
  );
  return (id: string) => shield || keys.has(id);
}

export function historyChange(
  left: Field | undefined,
  right: Field | undefined,
  x: string | undefined,
  y: string | undefined,
  mask: boolean,
  tr: Translate,
) {
  const before = mask ? (x ? "••••" : "—") : display(left, x, tr);
  const after = mask ? (y ? "••••" : "—") : display(right, y, tr);
  return before === after ? tr("内容已更改") : before + " → " + after;
}

export function display(f: Field | undefined, raw: string | undefined, tr: Translate) {
  if (!raw) return "—";
  if (!f) return tr("有值");
  try {
    const v = cellText(f, raw);
    if (f.type === "check") return v === "1" ? tr("已勾选") : tr("未勾选");
    if (f.type === "relation")
      return tr("关联记录") + " × " + JSON.parse(v).length;
    if (f.type === "note") return tr("关联笔记");
    if (f.type === "attachment")
      return tr("附件") + " × " + JSON.parse(v).length / 2;
    if (f.type === "location") {
      const p = JSON.parse(v);
      return p.name || p.address || tr("地理位置");
    }
    if (f.type === "choice" || f.type === "multi")
      return v
        .split("，")
        .map((s) => (f.options?.includes(s) ? s : tr("已失效选项")))
        .join("，");
    if (opaque.test(v) || /^\s*(?:\{|\[)/.test(v)) return tr("有值");
    if (
      /(?:^|\s)(?:Bearer\s+|sk-|gh[pousr]_|github_pat_|luma_|eev_|AQ\.|[\w.-]{35,})/i.test(
        v,
      )
    )
      return "••••";
    return v;
  } catch {
    return tr("有值");
  }
}
const viewLabels: Partial<Record<keyof TableView, string>> = {
  widths: "列宽",
  rowHeights: "行高",
  height: "行高",
  autoRowHeight: "行高",
  order: "列顺序",
  hidden: "隐藏字段",
  conditions: "筛选",
  extraConditions: "筛选",
  filter: "筛选",
  sorts: "排序",
  sort: "排序",
  group: "分组",
  subgroup: "分组",
  columnGroups: "列分组",
  frozen: "冻结列",
  layout: "布局",
  layoutField: "布局",
  highlights: "条件格式",
  readOnly: "只读",
  locked: "锁定视图",
  stats: "统计",
};
export function settings(old: TableView, next: TableView, tr: Translate) {
  const labels = new Set<string>();
  for (const k of Object.keys({ ...old, ...next }) as (keyof TableView)[]) {
    if (k === "title" || !changed(old[k], next[k])) continue;
    labels.add(tr(viewLabels[k] ?? "视图设置"));
  }
  return [...labels].join(" · ");
}
export function tableHistory(
  a: Sheet,
  b: Sheet,
  tr: Translate,
  current: Sheet = a,
) {
  const lines: string[] = [];
  const old = new Map((a.fields ?? initialFields).map((f) => [f.id, f]));
  const fields = new Map((b.fields ?? initialFields).map((f) => [f.id, f]));
  const hidden = historyMask(
    [a.title, b.title, current.title],
    a.fields ?? initialFields,
    b.fields ?? initialFields,
    current.fields ?? initialFields,
  );
  const title = (s: Sheet, values: Record<string, string>, i: number) => {
    const f = primaryField(s);
    return !hidden(f.id) && values[f.id]
      ? display(f, values[f.id], tr)
      : tr("记录 ") + (i + 1);
  };
  function config<T extends { title: string; id: string }>(
    kind: string,
    left: T[],
    right: T[],
    describe: (x: T, y: T) => string,
  ) {
    const previous = new Map(left.map((f) => [f.id, f]));
    for (const f of right) {
      const prior = previous.get(f.id);
      previous.delete(f.id);
      if (!prior) lines.push(join(tr("新增"), kind, f.title));
      else if (changed(prior, f))
        lines.push(
          join(
            tr("修改"),
            kind,
            prior.title === f.title ? f.title : prior.title + " → " + f.title,
            describe(prior, f),
          ),
        );
    }
    for (const f of previous.values())
      lines.push(join(tr("移除"), kind, f.title));
    const common = new Set(
      left.map((f) => f.id).filter((id) => !previous.has(id)),
    );
    if (
      changed(
        left.filter((f) => common.has(f.id)).map((f) => f.id),
        right.filter((f) => common.has(f.id)).map((f) => f.id),
      )
    )
      lines.push(join(kind, tr("调整顺序")));
  }
  config(
    tr("字段"),
    [...old.values()],
    [...fields.values()],
    (x, y) =>
      [
        x.type !== y.type ? "字段类型" : "",
        changed(x.options, y.options) ? "选项" : "",
        changed(x.colors, y.colors) ? "颜色" : "",
        changed(x.statusGroups, y.statusGroups) ? "状态分组" : "",
        x.formula !== y.formula ? "公式" : "",
      ]
        .filter(Boolean)
        .map(tr)
        .join(" · ") || (x.title === y.title ? tr("字段设置") : ""),
  );
  const defaults = [
    { id: "default", title: tr("默认视图"), filter: "", sort: false },
  ];
  config<TableView>(
    tr("视图"),
    a.views ?? defaults,
    b.views ?? defaults,
    (x, y) => settings(x, y, tr),
  );
  const prev = new Map(a.rows.map((r, i) => [r.id, { r, i }]));
  const remaining = new Set(b.rows.map((r) => r.id));
  const common = a.rows.filter((r) => remaining.has(r.id));
  let created = 0,
    edited = 0,
    index = 0;
  for (const [i, r] of b.rows.entries()) {
    const v = prev.get(r.id);
    prev.delete(r.id);
    const name = title(b, r.cells, i);
    if (!v) {
      lines.push(tr("新增 · ") + name);
      created++;
      continue;
    }
    if (common[index++].id !== r.id)
      lines.push(name + tr(" · 移到第 ") + (i + 1) + tr(" 行"));
    let dirty = false;
    for (const k of new Set([
      ...Object.keys(v.r.cells),
      ...Object.keys(r.cells),
    ])) {
      const x = v.r.cells[k],
        y = r.cells[k];
      if ((x ?? "") === (y ?? "")) continue;
      dirty = true;
      const label =
        name + " / " + ((fields.get(k) ?? old.get(k))?.title ?? tr("字段"));
      lines.push(
        join(
          label,
          historyChange(old.get(k), fields.get(k), x, y, hidden(k), tr),
        ),
      );
    }
    if (dirty) edited++;
  }
  for (const { r, i } of prev.values())
    lines.push(tr("移除 · ") + title(a, r.cells, i));
  lines.unshift(
    tr("新增 ") +
      created +
      tr(" · 修改 ") +
      edited +
      tr(" · 移除 ") +
      prev.size +
      tr(" 条记录"),
  );
  return lines;
}
