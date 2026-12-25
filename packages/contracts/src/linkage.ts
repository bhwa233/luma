import { z } from "zod";
const key = z.string().regex(/^[\w-]{1,160}$/);
const rule = z.strictObject({
  source: key,
  target: key,
  action: z.enum(["select", "filter", "navigate"]),
  sourceField: key.optional(),
  targetField: key.optional(),
  both: z.boolean(),
  scroll: z.boolean(),
});
export const linkageSchema = z
  .strictObject({
    mode: z.enum(["auto", "custom", "off"]),
    rules: z.array(rule).max(64),
  })
  .superRefine(({ mode, rules }, ctx) => {
    const pairs = new Set<string>();
    for (const r of rules) {
      const pair = r.source + ":" + r.target,
        reverse = r.target + ":" + r.source;
      if (
        r.source === r.target ||
        pairs.has(pair) ||
        (r.both && pairs.has(reverse)) ||
        !!r.sourceField !== !!r.targetField
      )
        ctx.addIssue({
          code: "custom",
          message: "联动目标重复或匹配字段不完整",
        });
      pairs.add(pair);
      if (r.both) pairs.add(reverse);
    }
    if (mode === "custom" && !rules.length)
      ctx.addIssue({ code: "custom", message: "请添加联动规则" });
  });
export type Linkage = z.infer<typeof linkageSchema>;
export type LinkRule = Linkage["rules"][number];
export type LinkSource = {
  id: string;
  table: string;
  title: string;
  kind: string;
  fields: { id: string; title: string }[];
  rows: { id: string; cells: Record<string, string> }[];
  numbers?: number[];
};
export type LinkPort = {
  id: number;
  numbers?: number[];
  edges: {
    to: number;
    action: LinkRule["action"];
    scroll: boolean;
    keys: number[];
    targets: number[];
  }[];
};
export function routing(
  config: Linkage | undefined,
  sources: Pick<LinkSource, "id" | "table" | "kind">[],
) {
  if (config?.mode === "off") return [];
  const rules: LinkRule[] =
    config?.mode === "custom"
      ? config.rules
      : sources.flatMap((s, i) =>
          sources
            .slice(i + 1)
            .filter((t) => t.table === s.table)
            .map((t) => ({
              source: s.id,
              target: t.id,
              action: "select" as const,
              both: true,
              scroll: true,
            })),
        );
  return rules.flatMap((r) =>
    r.both
      ? [
          r,
          {
            ...r,
            source: r.target,
            target: r.source,
            sourceField: r.targetField,
            targetField: r.sourceField,
          },
        ]
      : [r],
  );
}
// Only ordinal matches for the two projected views may cross the public boundary.
export function compileLinks(sources: LinkSource[], config?: Linkage) {
  const ports = new Map<string, LinkPort>();
  const byId = new Map(sources.map((s, i) => [s.id, { s, i }]));
  function port(s: LinkSource, i: number) {
    if (!ports.has(s.id)) ports.set(s.id, { id: i, edges: [] });
    return ports.get(s.id)!;
  }
  for (const r of routing(config, sources)) {
    const a = byId.get(r.source),
      b = byId.get(r.target);
    if (!a || !b) continue;
    const from = a.s,
      to = b.s;
    if (
      r.sourceField
        ? !from.fields.some((f) => f.id === r.sourceField) ||
          !to.fields.some((f) => f.id === r.targetField)
        : from.table !== to.table && r.action !== "navigate"
    )
      continue;
    const nav = r.action === "navigate";
    const tokens = new Map<string, number>();
    const targets = to.rows.map((row) => {
      const k = r.targetField ? row.cells[r.targetField] : row.id;
      if (!k || nav) return 0;
      if (!tokens.has(k)) tokens.set(k, tokens.size + 1);
      return tokens.get(k)!;
    });
    const keys = from.rows.map(
      (row) =>
        tokens.get(r.sourceField ? row.cells[r.sourceField] : row.id) ?? 0,
    );
    const used = new Set(keys);
    for (let j = 0; j < targets.length; j++)
      if (!used.has(targets[j])) targets[j] = 0;
    if (!nav && !keys.some(Boolean)) continue;
    const source = port(from, a.i),
      target = port(to, b.i);
    source.edges.push({
      to: b.i,
      action: r.action,
      scroll: r.scroll,
      keys,
      targets,
    });
    const numbers = from.numbers || to.numbers;
    if (!nav && numbers && !!from.numbers !== !!to.numbers) {
      const other = from.numbers ? target : source;
      const lookup = new Map<number, number>();
      (from.numbers ? keys : targets).forEach((k, j) => {
        if (k) lookup.set(k, lookup.has(k) ? 0 : numbers[j]);
      });
      other.numbers ??= (from.numbers ? targets : keys).map(
        (k) => lookup.get(k) ?? 0,
      );
    }
  }
  return ports;
}
