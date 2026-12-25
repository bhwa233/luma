import { z } from "zod";
import type { Field, Resource, Row, TableView } from "./index";
import { HOME_BOARD_ID } from "./homeId";
import { isMapId } from "./noteMap";
import { selectRows } from "./projection";

const propertyId = z.string().regex(/^np-[a-zA-Z0-9-]{1,100}$/);
const fieldId = z.union([
  propertyId,
  z.enum(["name", "path", "edited", "created"]),
]);
const unique = <T>(items: T[]) => new Set(items).size === items.length;
const option = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((x) => !/[,，]/.test(x));
export const notePropertyFieldSchema = z
  .strictObject({
    id: propertyId,
    title: z.string().trim().min(1).max(80),
    type: z.enum(["text", "number", "date", "choice", "multi", "check"]),
    options: z.array(option).max(100).optional(),
  })
  .superRefine((field, ctx) => {
    const choice = field.type === "choice" || field.type === "multi";
    if (
      (choice && (!field.options?.length || !unique(field.options))) ||
      (!choice && field.options)
    )
      ctx.addIssue({ code: "custom", message: "Invalid property options" });
  });
export type NotePropertyField = z.infer<typeof notePropertyFieldSchema>;
const condition = z.strictObject({
  field: fieldId,
  op: z.enum([
    "contains",
    "is",
    "not",
    "gt",
    "lt",
    "empty",
    "filled",
    "today",
    "week",
    "month",
    "hasAny",
  ]),
  value: z.string().max(1000),
});
export const noteLibraryViewSchema = z.strictObject({
  id: z.string().regex(/^nv-[a-zA-Z0-9-]{1,100}$/),
  title: z.string().trim().min(1).max(80),
  filter: z.literal("").default(""),
  sort: z.literal(false).default(false),
  query: z.string().max(500).default(""),
  kind: z.enum(["all", "note", "table"]).default("all"),
  conditions: z.array(condition).max(50).optional(),
  matchAny: z.boolean().optional(),
  extraConditions: z.array(condition).max(50).optional(),
  extraAny: z.boolean().optional(),
  eitherGroup: z.boolean().optional(),
  sorts: z
    .array(z.strictObject({ field: fieldId, desc: z.boolean() }))
    .max(30)
    .optional(),
  hidden: z.array(fieldId).max(100).optional(),
  widths: z.record(fieldId, z.number().finite().min(40).max(2000)).optional(),
  height: z.number().int().min(24).max(640).optional(),
});
export type NoteLibraryView = z.infer<typeof noteLibraryViewSchema>;
export const noteLibrarySchema = z
  .strictObject({
    fields: z.array(notePropertyFieldSchema).max(50),
    views: z.array(noteLibraryViewSchema).max(30),
  })
  .superRefine((config, ctx) => {
    if (
      !unique(config.fields.map((f) => f.id)) ||
      !unique(config.fields.map((f) => f.title.toLocaleLowerCase())) ||
      !unique(config.views.map((v) => v.id)) ||
      !unique(config.views.map((v) => v.title.toLocaleLowerCase()))
    )
      ctx.addIssue({ code: "custom", message: "Duplicate property or view" });
    const ids = new Set([
      "name",
      "path",
      "edited",
      "created",
      ...config.fields.map((f) => f.id),
    ]);
    for (const v of config.views) {
      const refs = [
        ...(v.conditions ?? []),
        ...(v.extraConditions ?? []),
        ...(v.sorts ?? []),
      ].map((x) => x.field);
      if (
        [...refs, ...(v.hidden ?? []), ...Object.keys(v.widths ?? {})].some(
          (id) => !ids.has(id),
        )
      )
        ctx.addIssue({ code: "custom", message: "Unknown property in view" });
    }
  });
export type NoteLibrary = z.infer<typeof noteLibrarySchema>;
export const notePropertyValuesSchema = z
  .record(propertyId, z.string().max(10000))
  .refine((v) => Object.keys(v).length <= 200);
export type NotePropertyValues = z.infer<typeof notePropertyValuesSchema>;
export const emptyNoteLibrary: NoteLibrary = { fields: [], views: [] };

export function noteLibrary(all: Resource[]): NoteLibrary {
  const home = all.find((r) => r.id === HOME_BOARD_ID);
  return home?.kind === "note"
    ? (home.pageStyle?.noteLibrary ?? emptyNoteLibrary)
    : emptyNoteLibrary;
}

/** Keep property IDs independent of titles and do not discard archived values. */
export function validateNoteProperty(field: NotePropertyField, raw: string) {
  if (typeof raw !== "string" || raw.length > 10000)
    throw Error("Invalid property value");
  const value = raw.trim();
  if (!value) return "";
  if (field.type === "text") return raw;
  if (field.type === "number") {
    if (
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ||
      !Number.isFinite(Number(value))
    )
      throw Error("Invalid number");
    return String(Number(value));
  }
  if (field.type === "date") {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      throw Error("Invalid date");
  }
  if (field.type === "check" && !["true", "false"].includes(value))
    throw Error("Invalid checkbox");
  if (field.type === "choice" && !field.options?.includes(value))
    throw Error("Invalid choice");
  if (field.type === "multi") {
    const tags = [
      ...new Set(
        value
          .split(/[,，]/)
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    ];
    if (tags.some((tag) => !field.options?.includes(tag)))
      throw Error("Invalid choice");
    return tags.join("，");
  }
  return value;
}

export function withNoteProperties(
  note: Resource,
  config: NoteLibrary,
  patch: NotePropertyValues,
) {
  if (
    note.kind !== "note" ||
    note.detailOf ||
    note.id === HOME_BOARD_ID ||
    isMapId(note.id) ||
    note.deleted ||
    note.purged ||
    note.pageStyle?.locked
  )
    throw Error("Note is not editable");
  const values = { ...note.pageStyle?.noteProperties };
  for (const [key, raw] of Object.entries(
    notePropertyValuesSchema.parse(patch),
  )) {
    const field = config.fields.find((f) => f.id === key);
    if (!field) throw Error("Unknown note property");
    const value = validateNoteProperty(field, raw);
    if (value === "") delete values[key];
    else values[key] = value;
  }
  return {
    ...note,
    pageStyle: {
      ...note.pageStyle,
      noteProperties: notePropertyValuesSchema.parse(values),
    },
  };
}

export function withNoteLibrary(home: Resource, config: NoteLibrary) {
  if (
    home.kind !== "note" ||
    home.id !== HOME_BOARD_ID ||
    home.deleted ||
    home.purged ||
    home.pageStyle?.locked
  )
    throw Error("Library is not editable");
  const next = noteLibrarySchema.parse(config);
  const previous = home.pageStyle?.noteLibrary ?? emptyNoteLibrary;
  for (const field of next.fields) {
    const old = previous.fields.find((f) => f.id === field.id);
    if (
      old &&
      (old.type !== field.type ||
        old.options?.some((v) => !field.options?.includes(v)))
    )
      throw Error("Property types and existing options are immutable");
  }
  return { ...home, pageStyle: { ...home.pageStyle, noteLibrary: next } };
}

/** Remove only the column definition and references; its values remain in history and the notes. */
export function removeNoteProperty(
  config: NoteLibrary,
  id: string,
): NoteLibrary {
  return {
    fields: config.fields.filter((f) => f.id !== id),
    views: config.views.map((v) => ({
      ...v,
      conditions: v.conditions?.filter((c) => c.field !== id),
      extraConditions: v.extraConditions?.filter((c) => c.field !== id),
      sorts: v.sorts?.filter((s) => s.field !== id),
      hidden: v.hidden?.filter((f) => f !== id),
      widths:
        v.widths &&
        Object.fromEntries(Object.entries(v.widths).filter(([k]) => k !== id)),
    })),
  };
}
export function libraryPropertyFields(config: NoteLibrary): Field[] {
  return config.fields.map((f) => ({ ...f }));
}
export function notePropertyCells(
  note: Resource,
  config: NoteLibrary,
): Record<string, string> {
  if (note.kind !== "note" || isMapId(note.id)) return {};
  return Object.fromEntries(
    config.fields.map((f) => [
      f.id,
      note.pageStyle?.noteProperties?.[f.id] ?? "",
    ]),
  );
}
export function libraryPath(
  note: Resource,
  byId: ReadonlyMap<string, Resource>,
) {
  const names: string[] = [];
  const visited = new Set<string>();
  let p = note.parent;
  while (p && !visited.has(p)) {
    visited.add(p);
    const parent = byId.get(p);
    if (!parent) break;
    names.unshift(parent.title);
    p = parent.parent;
  }
  return names.join(" / ");
}
export function projectNoteLibrary(
  rows: Row[],
  fields: Field[],
  view: TableView,
  query: string,
  locale: string,
) {
  return selectRows(
    rows,
    fields,
    view,
    (row, key) => row.cells[key] ?? "",
    query,
    locale,
  );
}
