import { z } from "zod";
import type { Field, Row } from "./index";
import { scalar } from "./records";
import { isoDay, dayNumber } from "./schedule";
const key = z.string().min(1).max(160);
const text = z.string().max(100000);
export const rangeScope = {
  recordIds: z.array(key).max(50000),
  fieldIds: z.array(key).min(1).max(500),
};
export const rangeOperation = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("replace"),
    find: text.min(1).max(2000),
    replacement: text,
    exact: z.boolean(),
    matchCase: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("set"), values: z.record(key, text) }),
  z.strictObject({
    kind: z.literal("sequence"),
    start: text,
    step: z.number().finite(),
  }),
  z.strictObject({
    kind: z.literal("paste"),
    matrix: z.array(z.array(text).min(1).max(500)).min(1).max(50000),
    transpose: z.boolean(),
    skipEmpty: z.boolean(),
    headers: z.boolean(),
    append: z.boolean(),
    expandColumns: z.boolean().optional(),
  }),
]);
export type RangeOperation = z.infer<typeof rangeOperation>;
export type RangeScope = { recordIds: string[]; fieldIds: string[] };
export const writableCell = (field: Field) =>
  !field.system &&
  ![
    "formula",
    "lookup",
    "relation",
    "note",
    "attachment",
    "button",
    "location",
  ].includes(field.type);
function resolve<T extends { id: string }>(items: T[], ids: string[]) {
  const map = new Map(items.map((i) => [i.id, i]));
  if (new Set(ids).size !== ids.length) throw Error("范围重复");
  return ids.map((id) => {
    const item = map.get(id);
    if (!item) throw Error("选区已变化");
    return item;
  });
}
export function sequence(field: Field, start: string, step: number, i: number) {
  if (field.type === "date") {
    if (!Number.isInteger(step)) throw Error("日期步长必须是整数");
    return isoDay(dayNumber(scalar(field, start)) + step * i);
  }
  if (field.type === "number" && start.trim())
    return String(Number((Number(start) + step * i).toPrecision(15)));
  const m = /^(.*?)(\d+)$/u.exec(start);
  if (field.type === "text" && m && Number.isInteger(step)) {
    const n = Number(m[2]) + step * i;
    if (Number.isSafeInteger(n))
      return (
        m[1] +
        (n < 0 ? "-" : "") +
        String(Math.abs(n)).padStart(m[2].length, "0")
      );
  }
  throw Error("请选择数字、日期或末尾带编号的文本");
}
export function replaceText(
  value: string,
  op: Extract<RangeOperation, { kind: "replace" }>,
) {
  if (!op.find) return value;
  const needle = op.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    op.exact ? "^" + needle + "$" : needle,
    op.matchCase ? "gu" : "giu",
  );
  let length = value.length;
  return value.replace(re, (match) => {
    length += op.replacement.length - match.length;
    if (length > 100000) throw Error("替换后内容过长");
    return op.replacement;
  });
}
export function additionalTextFields(
  fields: Field[],
  count: number,
  base = "字段",
): Field[] {
  const used = new Set(fields.map((f) => f.title.trim()));
  let n = 1;
  return Array.from({ length: count }, () => {
    while (used.has(base + " " + n)) n++;
    return { id: crypto.randomUUID(), title: base + " " + n++, type: "text" };
  });
}

export function insertFieldOrder(
  fields: Field[],
  order: string[] | undefined,
  before: string,
  newId: string,
) {
  const keys = new Set(fields.map((f) => f.id));
  const result = [...new Set([...(order ?? []), ...keys])].filter((k) =>
    keys.has(k),
  );
  const at = result.indexOf(before);
  if (at < 0) throw Error("选区已变化");
  result.splice(at, 0, newId);
  return result;
}

export function editRange(
  rows: Row[],
  fields: Field[],
  scope: RangeScope,
  op: RangeOperation,
) {
  const addedFields: Field[] = [];
  const selected = resolve(rows, scope.recordIds);
  let columns = resolve(fields, scope.fieldIds);
  const changes: {
    recordId: string;
    fieldId: string;
    before: string;
    after: string;
  }[] = [];
  let size = 0;
  const edits = new Map<string, Row>(),
    added: Row[] = [];
  function put(r: Row, f: Field, value: string) {
    const before = r.cells[f.id] ?? "";
    if (!writableCell(f)) throw Error("选区包含只读字段");
    const after = scalar(f, value);
    if (before === after) return;
    size += after.length;
    if (size > 10000000) throw Error("请分批修改");
    const updated = edits.get(r.id) ?? { ...r, cells: { ...r.cells } };
    updated.cells[f.id] = after;
    edits.set(r.id, updated);
    changes.push({ recordId: r.id, fieldId: f.id, before, after });
  }
  switch (op.kind) {
    case "set": {
      if (
        !Object.keys(op.values).length ||
        Object.keys(op.values).some((id) => !columns.some((f) => f.id === id))
      )
        throw Error("请选择要修改的字段");
      for (const r of selected)
        for (const f of columns)
          if (Object.hasOwn(op.values, f.id)) put(r, f, op.values[f.id]);
      break;
    }
    case "replace": {
      for (const r of selected)
        for (const f of columns) {
          if (!writableCell(f)) continue;
          const before = r.cells[f.id] ?? "",
            after = replaceText(before, op);
          if (before !== after) put(r, f, after);
        }
      break;
    }
    case "sequence": {
      if (columns.length !== 1) throw Error("请选择一个字段");
      selected.forEach((r, i) =>
        put(r, columns[0], sequence(columns[0], op.start, op.step, i)),
      );
      break;
    }
    case "paste": {
      const values = op.matrix;
      if (!values.length || values.some((v) => v.length !== values[0].length))
        throw Error("粘贴列数不一致");
      const matrix = op.transpose
        ? values[0].map((_, i) => values.map((row) => row[i]))
        : values.slice();
      if (op.headers) {
        const names = matrix.shift()!;
        columns = names.map((name) => {
          const matches = columns.filter((f) => f.title === name.trim());
          if (matches.length !== 1) throw Error("表头未匹配唯一字段");
          return matches[0];
        });
        if (new Set(columns).size !== columns.length) throw Error("表头重复");
      }
      if (
        op.expandColumns &&
        !op.headers &&
        matrix.length &&
        matrix[0].length > columns.length
      ) {
        if (matrix[0].length > 500) throw Error("请分批修改");
        addedFields.push(
          ...additionalTextFields(fields, matrix[0].length - columns.length),
        );
        columns = columns.concat(addedFields);
      }
      if (!matrix.length || matrix[0].length > columns.length)
        throw Error("粘贴区域超出可见列或列数不一致");
      if (!op.append && matrix.length > selected.length)
        throw Error("请允许追加新行或缩小粘贴范围");
      matrix.forEach((values, i) => {
        const row = selected[i] ?? { id: crypto.randomUUID(), cells: {} };
        if (!selected[i]) added.push(row);
        values.forEach((value, j) => {
          if (value || !op.skipEmpty) put(row, columns[j], value);
        });
      });
      break;
    }
  }
  return {
    rows: [...rows, ...added].map((row) => edits.get(row.id) ?? row),
    changes,
    addedFields,
    added: added.map((r) => r.id),
  };
}
export function copyRange(
  rows: Row[],
  fields: Field[],
  scope: RangeScope,
  format: "tsv" | "csv" | "json",
  header: boolean,
) {
  const selected = resolve(rows, scope.recordIds),
    columns = resolve(fields, scope.fieldIds);
  const values = selected.map((r) => columns.map((f) => r.cells[f.id] ?? ""));
  if (header) values.unshift(columns.map((f) => f.title));
  if (format === "json") return JSON.stringify(values, null, 2);
  const sep = format === "csv" ? "," : "\t";
  return values
    .map((row) =>
      row
        .map((v) =>
          /^[=+@\t\r-]/.test(v) && !/^-\d+(?:\.\d+)?$/.test(v) ? "'" + v : v,
        )
        .map((v) =>
          v.includes(sep) || /["\r\n]/.test(v)
            ? '"' + v.replaceAll('"', '""') + '"'
            : v,
        )
        .join(sep),
    )
    .join("\r\n");
}
