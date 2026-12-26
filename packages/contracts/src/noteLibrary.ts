import { z } from "zod";
import type { Field, Resource, Row, TableView } from "./index";
import { HOME_BOARD_ID } from "./homeId";
import { isMapId } from "./noteMap";
import { selectRows } from "./projection";

const propertyId = z.string().regex(/^np-[a-zA-Z0-9-]{1,100}$/);
const fieldId = z.union([
  propertyId,
  z.enum(["name", "path", "edited", "created", "tags", "aliases"]),
]);
const unique = <T>(items: T[]) => new Set(items).size === items.length;
const option = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((x) => !/[,，]/.test(x));
export const typedNotePropertySchema = z.union([
  z.string().max(10000),
  z.number().finite(),
  z.boolean(),
  z.array(z.string().max(1000)).max(200),
]);
export const notePropertyFieldSchema = z
  .strictObject({
    id: propertyId,
    title: z.string().trim().min(1).max(80),
    type: z.enum([
      "text",
      "number",
      "date",
      "choice",
      "multi",
      "check",
      "list",
      "reference",
    ]),
    options: z.array(option).max(100).optional(),
    defaultValue: typedNotePropertySchema.optional(),
  })
  .superRefine((field, ctx) => {
    const choice = field.type === "choice" || field.type === "multi";
    if (
      (choice && (!field.options?.length || !unique(field.options))) ||
      (!choice && field.options)
    )
      ctx.addIssue({ code: "custom", message: "Invalid property options" });
    if (field.defaultValue !== undefined) {
      try {
        if (field.type === "reference") throw Error();
        canonicalNoteProperty(field, field.defaultValue);
      } catch {
        ctx.addIssue({ code: "custom", message: "Invalid default value" });
      }
    }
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
  tagId: z
    .string()
    .regex(/^nt-[a-zA-Z0-9-]{1,100}$/)
    .optional(),
  layout: z.enum(["grid", "list", "gallery"]).optional(),
  within: z.string().max(200).optional(),
  linkedTo: z.string().regex(/^[\w-]{1,160}$/).optional(),
  group: fieldId.optional(),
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
const tagId = z.string().regex(/^nt-[a-zA-Z0-9-]{1,100}$/);
const tagName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((v) => !/[/\\,，]/.test(v));
export const noteTagSchema = z.strictObject({
  id: tagId,
  name: tagName,
  parentId: tagId.optional(),
  mergedInto: tagId.optional(),
});
export type NoteTag = z.infer<typeof noteTagSchema>;
export const normalizeNoteName = (s: string) =>
  s.normalize("NFKC").trim().toLowerCase();
export function canonicalTag(tags: NoteTag[], id: string): string | undefined {
  const seen = new Set<string>();
  let next: string | undefined = id;
  while (next && !seen.has(next)) {
    seen.add(next);
    const t: NoteTag | undefined = tags.find((x) => x.id === next);
    if (!t) return;
    if (!t.mergedInto) return t.id;
    next = t.mergedInto;
  }
}
export function tagPath(tags: NoteTag[], id: string) {
  const parts: string[] = [],
    seen = new Set<string>();
  let cur = canonicalTag(tags, id);
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const t: NoteTag | undefined = tags.find((x) => x.id === cur);
    if (!t) break;
    parts.unshift(t.name);
    cur = t.parentId && canonicalTag(tags, t.parentId);
  }
  return parts.join("/");
}
function tagValid(tags: NoteTag[]) {
  if (!unique(tags.map((t) => t.id))) return false;
  const siblings = new Set<string>();
  for (const t of tags) {
    if (!canonicalTag(tags, t.id)) return false;
    if (t.parentId && !canonicalTag(tags, t.parentId)) return false;
    if (t.mergedInto) continue;
    const key =
      (t.parentId ? canonicalTag(tags, t.parentId) : "") +
      ":" +
      normalizeNoteName(t.name);
    if (siblings.has(key)) return false;
    siblings.add(key);
    let p = t.parentId;
    const seen = new Set([t.id]);
    while (p) {
      const resolved = canonicalTag(tags, p);
      if (!resolved || seen.has(resolved)) return false;
      seen.add(resolved);
      p = tags.find((x) => x.id === resolved)?.parentId;
    }
  }
  return true;
}
export const noteLibrarySchema = z
  .strictObject({
    fields: z.array(notePropertyFieldSchema).max(50),
    views: z.array(noteLibraryViewSchema).max(30),
    tags: z.array(noteTagSchema).max(1000).optional(),
  })
  .superRefine((config, ctx) => {
    if (
      !unique(config.fields.map((f) => f.id)) ||
      !unique(config.fields.map((f) => f.title.toLocaleLowerCase())) ||
      !unique(config.views.map((v) => v.id)) ||
      !unique(config.views.map((v) => v.title.toLocaleLowerCase()))
    )
      ctx.addIssue({ code: "custom", message: "Duplicate property or view" });
    if (!tagValid(config.tags ?? []))
      ctx.addIssue({ code: "custom", message: "Invalid tag hierarchy" });
    const ids = new Set([
      "name",
      "path",
      "edited",
      "created",
      "tags",
      "aliases",
      ...config.fields.map((f) => f.id),
    ]);
    for (const v of config.views) {
      const refs = [
        ...(v.conditions ?? []),
        ...(v.extraConditions ?? []),
        ...(v.sorts ?? []),
      ].map((x) => x.field);
      if (
        (v.tagId && !canonicalTag(config.tags ?? [], v.tagId)) ||
        [
          ...refs,
          ...(v.group ? [v.group] : []),
          ...(v.hidden ?? []),
          ...Object.keys(v.widths ?? {}),
        ].some((id) => !ids.has(id))
      )
        ctx.addIssue({ code: "custom", message: "Unknown property in view" });
    }
  });
export type NoteLibrary = z.infer<typeof noteLibrarySchema>;
export const notePropertyValuesSchema = z
  .record(propertyId, z.string().max(10000))
  .refine((v) => Object.keys(v).length <= 200);
export type NotePropertyValues = z.infer<typeof notePropertyValuesSchema>;
export const noteMetadataSchema = z.strictObject({
  properties: z
    .record(propertyId, typedNotePropertySchema)
    .refine((v) => Object.keys(v).length <= 200)
    .optional(),
  tagIds: z.array(tagId).max(200).refine(unique).optional(),
  aliases: z
    .array(z.string().trim().min(1).max(200))
    .max(50)
    .refine((v) => unique(v.map(normalizeNoteName)))
    .optional(),
});
export type NoteMetadata = z.infer<typeof noteMetadataSchema>;
export const notePropertyPatchSchema = z
  .record(propertyId, typedNotePropertySchema.nullable())
  .refine((v) => Object.keys(v).length <= 200);
export const noteMetadataPatchSchema = z.strictObject({
  properties: notePropertyPatchSchema.optional(),
  tagIds: noteMetadataSchema.shape.tagIds,
  aliases: noteMetadataSchema.shape.aliases,
});
export type NoteMetadataPatch = z.infer<typeof noteMetadataPatchSchema>;
export function propertyText(value: unknown): string {
  return Array.isArray(value)
    ? value.join("，")
    : value === undefined || value === null
      ? ""
      : String(value);
}
export function noteMeta(r: Resource): NoteMetadata {
  if (r.kind !== "note") return {};
  // Legacy preview/history values are readable but new writes always use the domain fields.
  return (
    r.noteMetadata ??
    (r.pageStyle?.noteProperties
      ? { properties: r.pageStyle.noteProperties }
      : {})
  );
}
export function noteTagIds(r: Resource, config: NoteLibrary) {
  return [
    ...new Set(
      (noteMeta(r).tagIds ?? [])
        .map((id) => canonicalTag(config.tags ?? [], id))
        .filter((id): id is string => !!id),
    ),
  ];
}
export function matchesNoteTag(
  r: Resource,
  config: NoteLibrary,
  requested: string,
) {
  const tags = config.tags ?? [];
  const selected = canonicalTag(tags, requested);
  return (
    !!selected &&
    noteTagIds(r, config).some((id) => {
      let p: string | undefined = id;
      const seen = new Set<string>();
      while (p && !seen.has(p)) {
        if (p === selected) return true;
        seen.add(p);
        const parent: string | undefined = tags.find(
          (t) => t.id === p,
        )?.parentId;
        p = parent && canonicalTag(tags, parent);
      }
      return false;
    })
  );
}
export function mergeNoteTag(
  config: NoteLibrary,
  source: string,
  target: string,
): NoteLibrary {
  const tags = config.tags ?? [];
  const a = canonicalTag(tags, source),
    b = canonicalTag(tags, target);
  if (!a || !b || a === b) throw Error("Invalid tag merge");
  return noteLibrarySchema.parse({
    ...config,
    tags: tags.map((t) =>
      t.id === a
        ? { ...t, mergedInto: b }
        : t.parentId === a
          ? { ...t, parentId: b }
          : t,
    ),
  });
}
export function withinNoteLibrary(
  r: Resource,
  within: string,
  byId: ReadonlyMap<string, Resource>,
) {
  const seen = new Set<string>();
  let p: Resource | undefined = r;
  while (p && !seen.has(p.id)) {
    if (p.id === within) return true;
    seen.add(p.id);
    p = p.parent ? byId.get(p.parent) : undefined;
  }
  return false;
}
export const emptyNoteLibrary: NoteLibrary = { fields: [], views: [] };

export function noteLibrary(all: Resource[]): NoteLibrary {
  const home = all.find((r) => r.id === HOME_BOARD_ID);
  return home?.kind === "note"
    ? (home.noteLibraryConfig ??
        home.pageStyle?.noteLibrary ??
        emptyNoteLibrary)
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
  if (field.type === "list")
    return [
      ...new Set(
        value
          .split(/[,，]/)
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    ].join("，");
  if (field.type === "reference") return value;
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

function canonicalNoteProperty(
  field: NotePropertyField,
  raw: z.infer<typeof typedNotePropertySchema> | null,
) {
  if (raw === null || raw === "" || (Array.isArray(raw) && !raw.length))
    return undefined;
  if (Array.isArray(raw)) {
    if (!["multi", "list"].includes(field.type))
      throw Error("Invalid property type");
    const items = [...new Set(raw.map((x) => x.trim()).filter(Boolean))];
    if (
      field.type === "multi" &&
      items.some((x) => !field.options?.includes(x))
    )
      throw Error("Invalid choice");
    return items.length ? items : undefined;
  }
  if (
    (typeof raw === "number" && field.type !== "number") ||
    (typeof raw === "boolean" && field.type !== "check")
  )
    throw Error("Invalid property type");
  const value = validateNoteProperty(field, propertyText(raw));
  if (!value) return undefined;
  return field.type === "number"
    ? Number(value)
    : field.type === "check"
      ? value === "true"
      : field.type === "multi" || field.type === "list"
        ? value.split("，")
        : value;
}
export function applyNoteDefaults(
  note: Resource,
  config: NoteLibrary,
  resources: Resource[] = [],
): Resource {
  if (
    note.kind !== "note" ||
    note.detailOf ||
    isMapId(note.id) ||
    note.id === HOME_BOARD_ID ||
    note.pageStyle?.board ||
    note.noteMetadata ||
    note.pageStyle?.noteProperties
  )
    return note;
  const properties = Object.fromEntries(
    config.fields
      .filter((f) => f.defaultValue !== undefined)
      .map((f) => [f.id, f.defaultValue!]),
  );
  return Object.keys(properties).length
    ? withNoteMetadata(note, config, { properties }, resources)
    : note;
}
export function withNoteMetadata(
  note: Resource,
  config: NoteLibrary,
  patch: NoteMetadataPatch,
  resources?: Resource[],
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
  const parsed = noteMetadataPatchSchema.parse(patch);
  const meta = noteMeta(note),
    values = { ...meta.properties };
  // Migrate known legacy string values on touch, keep archived/unknown values.
  if (!note.noteMetadata && note.pageStyle?.noteProperties)
    for (const [key, raw] of Object.entries(values)) {
      const field = config.fields.find((f) => f.id === key);
      if (field)
        try {
          const value = canonicalNoteProperty(field, raw);
          if (value !== undefined) values[key] = value;
        } catch {}
    }
  for (const [key, raw] of Object.entries(parsed.properties ?? {})) {
    const field = config.fields.find((f) => f.id === key);
    if (!field) throw Error("Unknown note property");
    const value = canonicalNoteProperty(field, raw);
    if (value === undefined) {
      delete values[key];
      continue;
    }
    if (
      field.type === "reference" &&
      value !== values[key] &&
      !resources?.some(
        (r) =>
          r.id === value &&
          r.kind === "note" &&
          !r.deleted &&
          !r.purged &&
          !r.detailOf &&
          !isMapId(r.id) &&
          r.id !== HOME_BOARD_ID,
      )
    )
      throw Error("Invalid note reference");
    values[key] = value;
  }
  const tags = config.tags ?? [];
  const tagIds = parsed.tagIds?.map((id) => canonicalTag(tags, id));
  if (tagIds?.some((id) => !id)) throw Error("Unknown tag");
  const next = noteMetadataSchema.parse({
    ...meta,
    properties: values,
    ...(tagIds ? { tagIds: [...new Set(tagIds)] } : {}),
    ...(parsed.aliases ? { aliases: parsed.aliases } : {}),
  });
  const pageStyle = { ...note.pageStyle };
  delete pageStyle.noteProperties;
  return {
    ...note,
    pageStyle: Object.keys(pageStyle).length ? pageStyle : undefined,
    noteMetadata: next,
  };
}
export function withNoteProperties(
  note: Resource,
  config: NoteLibrary,
  patch: NoteMetadataPatch["properties"],
  resources?: Resource[],
) {
  return withNoteMetadata(note, config, { properties: patch }, resources);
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
  const previous =
    home.noteLibraryConfig ?? home.pageStyle?.noteLibrary ?? emptyNoteLibrary;
  for (const field of next.fields) {
    const old = previous.fields.find((f) => f.id === field.id);
    if (
      old &&
      (old.type !== field.type ||
        old.options?.some((v) => !field.options?.includes(v)))
    )
      throw Error("Property types and existing options are immutable");
  }
  for (const old of previous.tags ?? []) {
    const t = next.tags?.find((x) => x.id === old.id);
    if (!t || (old.mergedInto && t.mergedInto !== old.mergedInto))
      throw Error("Tag IDs and merged redirects must be preserved");
  }
  const pageStyle = { ...home.pageStyle };
  delete pageStyle.noteLibrary;
  return { ...home, pageStyle, noteLibraryConfig: next };
}

/** Remove only the column definition and references; its values remain in history and the notes. */
export function removeNoteProperty(
  config: NoteLibrary,
  id: string,
): NoteLibrary {
  return {
    ...config,
    fields: config.fields.filter((f) => f.id !== id),
    views: config.views.map((v) => ({
      ...v,
      conditions: v.conditions?.filter((c) => c.field !== id),
      extraConditions: v.extraConditions?.filter((c) => c.field !== id),
      group: v.group === id ? undefined : v.group,
      sorts: v.sorts?.filter((s) => s.field !== id),
      hidden: v.hidden?.filter((f) => f !== id),
      widths:
        v.widths &&
        Object.fromEntries(Object.entries(v.widths).filter(([k]) => k !== id)),
    })),
  };
}
export function libraryPropertyFields(config: NoteLibrary): Field[] {
  return [
    ...config.fields.map((f): Field => ({
      id: f.id,
      title: f.title,
      type: f.type === "list" || f.type === "reference" ? "text" : f.type,
      options: f.options,
    })),
    { id: "tags", title: "笔记标签", type: "text" },
    { id: "aliases", title: "别名", type: "text" },
  ];
}
export function notePropertyCells(
  note: Resource,
  config: NoteLibrary,
  byId?: ReadonlyMap<string, Resource>,
): Record<string, string> {
  if (note.kind !== "note" || isMapId(note.id)) return {};
  const meta = noteMeta(note);
  return {
    tags: noteTagIds(note, config)
      .map((id) => tagPath(config.tags ?? [], id))
      .join("，"),
    aliases: (meta.aliases ?? []).join("，"),
    ...Object.fromEntries(
      config.fields.map((f) => {
        const v = propertyText(meta.properties?.[f.id]);
        return [
          f.id,
          f.type === "reference" && v ? (byId?.get(v)?.title ?? v) : v,
        ];
      }),
    ),
  };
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
