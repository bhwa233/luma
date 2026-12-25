import type { Field } from "./index";
const legacy = [
  "#f59e0b",
  "#3b82f6",
  "#22a65a",
  "#ef5350",
  "#a78bfa",
  "#14b8a6",
  "#ec4899",
  "#6366f1",
  "#f97316",
  "#909399",
];
export const palette = [
  ...legacy,
  "#06b6d4",
  "#84a630",
  "#c45d38",
  "#be64da",
  "#327885",
  "#ad7a59",
];
const priorities = [
  palette[3],
  palette[0],
  palette[1],
  palette[2],
  ...legacy.slice(4),
];
export const validColor = (color: string) => /^#[0-9a-f]{6}$/i.test(color);
export function defaultColor(
  index: number,
  fieldId?: string,
  optionId?: string,
) {
  const priority = fieldId === "priority";
  const original = (
    priority
      ? ["priority0", "priority1", "priority2"]
      : fieldId === "status"
        ? ["todo", "doing", "done"]
        : []
  ).indexOf(optionId ?? "");
  const colors = priority ? priorities : legacy;
  return colors[(original >= 0 ? original : index) % colors.length];
}
export function optionColor(
  field: Pick<Field, "id" | "colors" | "optionIds">,
  index: number,
) {
  const color = field.colors?.[index];
  return color && validColor(color)
    ? color
    : defaultColor(index, field.id, field.optionIds?.[index]);
}

// Existing fields without stored colors keep the original ten-color cycle.
const semantics = [
  /^(待处理|未开始|未打点|todo|not started|pending)$/i,
  /^(进行中|处理中|审核中|低优先级|p2|in progress|processing|low)$/i,
  /^(已完成|成功|正常|已打点|done|completed|success)$/i,
  /^(失败|异常|已逾期|高优先级|p0|failed|overdue|high)$/i,
  /^(暂停|已暂停|警告|待确认|中优先级|p1|paused|warning|medium)$/i,
];
const tones = [9, 1, 2, 3, 0];
function preferred(label: string) {
  const i = semantics.findIndex((re) => re.test(label.trim()));
  return i < 0 ? undefined : palette[tones[i]];
}

// OKLCH to sRGB, using alternating lightness bands and golden-angle hues.
function extended(i: number) {
  const h = i * 2.39996323,
    L = [0.65, 0.76, 0.55][i % 3],
    a = 0.14 * Math.cos(h),
    b = 0.14 * Math.sin(h);
  const l = (L + 0.39633778 * a + 0.21580376 * b) ** 3,
    m = (L - 0.10556135 * a - 0.06385417 * b) ** 3,
    s = (L - 0.08948418 * a - 1.29148555 * b) ** 3;
  return (
    "#" +
    [
      4.076742 * l - 3.307712 * m + 0.23097 * s,
      -1.268438 * l + 2.609757 * m - 0.341319 * s,
      -0.004196 * l - 0.703419 * m + 1.707615 * s,
    ]
      .map((x) => {
        const y = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
        return Math.round(Math.min(1, Math.max(0, y)) * 255)
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}

export function optionAllocator(fieldId: string, colors: string[]) {
  const used = new Set(colors.map((c) => c.toLowerCase()));
  const seed = Array.from(fieldId).reduce(
    (n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0,
    0,
  );
  let extra = seed % 360;
  const candidates = palette
    .map((_, i) => palette[(i + seed) % palette.length])
    .filter((c) => !used.has(c));
  return (label: string) => {
    let color = preferred(label);
    if (!color || used.has(color)) {
      if (candidates.length) {
        let best = -1;
        for (const c of candidates) {
          let nearest = Infinity;
          for (const taken of used) {
            let distance = 0;
            for (const j of [1, 3, 5])
              distance +=
                (parseInt(c.slice(j, j + 2), 16) -
                  parseInt(taken.slice(j, j + 2), 16)) **
                2;
            nearest = Math.min(distance, nearest);
          }
          if (nearest > best) {
            color = c;
            best = nearest;
          }
        }
      } else {
        do {
          color = extended(extra++);
        } while (used.has(color));
      }
    }
    const chosen = color!;
    used.add(chosen);
    const index = candidates.indexOf(chosen);
    if (index >= 0) candidates.splice(index, 1);
    return chosen;
  };
}

export function assignOptionColors(f: Field, old?: Field) {
  if (!f.options || !["choice", "multi"].includes(f.type)) return;
  const ids = new Map(old?.optionIds?.map((id, i) => [id, i]));
  const labels = new Map(old?.options?.map((name, i) => [name, i]));
  const colors = f.options.map((name, i) => {
    const supplied = f.colors?.[i];
    if (supplied && validColor(supplied)) return supplied;
    const prior = ids.get(f.optionIds?.[i] ?? "") ?? labels.get(name);
    return old && prior !== undefined ? optionColor(old, prior) : "";
  });
  f.colors = completeOptionColors(f.id, f.options, colors);
}

export function completeOptionColors(
  id: string,
  options: string[],
  existing: string[] = [],
  used: string[] = [],
) {
  const colors = [...existing];
  const allocate = optionAllocator(id, [...used, ...colors.filter(Boolean)]);
  // Reserve semantic colors before ordinary categories in the same batch.
  for (const [i, name] of options.entries())
    if (!colors[i] && preferred(name)) colors[i] = allocate(name);
  return options.map((name, i) => colors[i] || allocate(name));
}

// Only derive colors for values that are actually visible to the viewer.
export function valueColors(field: Field | undefined, value: string) {
  if (!value || !field?.options || !["choice", "multi"].includes(field.type))
    return [];
  return (field.type === "multi" ? value.split("，") : [value]).map((name) => {
    const index = field.options!.indexOf(name);
    return index < 0 ? "" : optionColor(field, index);
  });
}

export const statusKinds = ["todo", "doing", "done"] as const;
export type StatusKind = (typeof statusKinds)[number];
export function isStatus(field?: Field) {
  return (
    field?.type === "choice" &&
    (field.statusGroups !== undefined
      ? !!field.statusGroups
      : field.id === "status")
  );
}
export function statusKind(label: string): StatusKind {
  if (
    /^(已完成|完成|已取消|已读|done|completed|cancelled|canceled)$/i.test(label)
  )
    return "done";
  if (
    /^(进行中|处理中|审批中|审核中|在读|已暂停|doing|in progress)$/i.test(label)
  )
    return "doing";
  return "todo";
}
export function groupAt(field: Field, i: number) {
  return (
    (field.statusGroups && field.statusGroups[i]) ||
    statusKind(field.options?.[i] ?? "")
  );
}

// Extend the option dictionary in a single pass without changing saved IDs or colors.
export function appendOptions(field: Field, values: string[]): Field {
  const known = new Set(field.options);
  const added = [...new Set(values)].filter((v) => !known.has(v));
  if (!added.length) return field;
  const options = field.options ?? [];
  const next = {
    ...field,
    options: [...options, ...added],
    ...(field.statusGroups
      ? { statusGroups: [...field.statusGroups, ...added.map(statusKind)] }
      : {}),
    optionIds: [
      ...(field.optionIds ?? options.map(() => crypto.randomUUID())),
      ...added.map(() => crypto.randomUUID()),
    ],
  };
  assignOptionColors(next, field);
  return next;
}
