import { cellText, cellWire, initialFields } from "./cells";
import { cloneBlock } from "./document";
import { scalar, type SheetResource } from "./records";
import {
  detailId,
  type Block,
  type Resource,
  type Row,
  type NoteResource,
} from "./index";

import { definitionSchema } from "./workflow";
import { z } from "zod";
export const recordScheduleSchema = definitionSchema
  .pick({ hour: true, minute: true, zone: true, weekday: true, monthday: true })
  .required({ hour: true, minute: true, zone: true })
  .strict()
  .refine((v) => v.weekday === undefined || v.monthday === undefined);
export type RecordSchedule = z.infer<typeof recordScheduleSchema>;
export type RecordTemplate = {
  schedule?: RecordSchedule;
  id: string;
  title: string;
  cells: Record<string, string>;
  types: Record<string, string>;
  doc?: Block;
  dateFields: string[];
  sourceId: string;
  sourceTable: string;
};
export type TemplateChange =
  | {
      action: "schedule_record_template";
      templateId: string;
      schedule: RecordSchedule | null;
    }
  | {
      action: "save_record_template";
      recordId: string;
      title: string;
      templateId?: string;
      dateFields?: string[];
      includeBody?: boolean;
    }
  | { action: "rename_record_template"; templateId: string; title: string }
  | { action: "delete_record_template"; templateId: string }
  | {
      action: "default_record_template";
      templateId: string | null;
      viewId?: string;
    };

export function changeRecordTemplates(
  table: SheetResource,
  all: Resource[],
  cmd: TemplateChange,
  newId: string,
) {
  const list = [...(table.recordTemplates ?? [])];
  const defaults = { ...table.recordDefaults };
  const id = cmd.templateId ?? newId;
  const index = list.findIndex((t) => t.id === id);
  if (cmd.templateId && index < 0) throw Error("Template not found");
  if (cmd.action === "schedule_record_template") {
    if (cmd.schedule && list[index].doc && table.detailMode === "off")
      throw Error("Record details are disabled");
    list[index] = {
      ...list[index],
      schedule: cmd.schedule
        ? recordScheduleSchema.parse(cmd.schedule)
        : undefined,
    };
  } else if (cmd.action === "default_record_template") {
    if (
      cmd.viewId &&
      !(table.views ?? [{ id: "default" }]).some((v) => v.id === cmd.viewId)
    )
      throw Error("Unknown view");
    const key = cmd.viewId ? "view-" + cmd.viewId : "table";
    if (cmd.templateId) defaults[key] = id;
    else delete defaults[key];
  } else if (cmd.action === "delete_record_template") {
    if (list[index].schedule) throw Error("Disable the schedule first");
    list.splice(index, 1);
    for (const key of Object.keys(defaults))
      if (defaults[key] === id) delete defaults[key];
  } else {
    const title = cmd.title.trim();
    if (
      !title ||
      title.length > 500 ||
      list.some((t) => t.title === title && t.id !== id)
    )
      throw Error("Invalid template title");
    if (cmd.action === "rename_record_template")
      list[index] = { ...list[index], title };
    else {
      if (list[index]?.schedule) throw Error("Disable the schedule first");
      const row = table.rows.find((r) => r.id === cmd.recordId);
      if (!row || (!cmd.templateId && (index >= 0 || list.length >= 100)))
        throw Error("Invalid template source");
      const fields = table.fields ?? initialFields;
      const cells: Record<string, string> = {},
        types: Record<string, string> = {};
      for (const f of fields) {
        if (
          f.system ||
          f.inverse ||
          ["lookup", "formula", "button"].includes(f.type)
        )
          continue;
        types[f.id] = f.type;
        if (row.cells[f.id]) cells[f.id] = row.cells[f.id];
      }
      const dateFields = [...new Set(cmd.dateFields ?? [])];
      if (dateFields.some((k) => types[k] !== "date"))
        throw Error("Invalid date field");
      const note = all.find(
        (n) =>
          n.id === detailId(table.id, row.id) &&
          n.detailOf?.table === table.id &&
          n.detailOf.row === row.id &&
          !n.deleted,
      );
      const tpl: RecordTemplate = {
        id,
        title,
        cells,
        types,
        dateFields,
        sourceId: row.id,
        sourceTable: table.id,
      };
      if (
        cmd.includeBody !== false &&
        note?.kind === "note" &&
        table.detailMode !== "off"
      )
        tpl.doc = structuredClone(note.doc);
      if (index < 0) list.push(tpl);
      else list[index] = tpl;
    }
  }
  return { ...table, recordTemplates: list, recordDefaults: defaults };
}

export function recordFromTemplate(
  table: SheetResource,
  templateId: string,
  rowId: string,
  today: string,
): Row {
  const t = table.recordTemplates?.find((t) => t.id === templateId);
  if (!t || table.rows.some((r) => r.id === rowId))
    throw Error("Invalid template or row");
  const cells: Record<string, string> = {};
  for (const f of table.fields ?? initialFields) {
    if (f.system || f.inverse || t.types[f.id] !== f.type) continue;
    if (t.dateFields.includes(f.id)) {
      cells[f.id] = scalar(f, today);
      continue;
    }
    const value = t.cells[f.id];
    if (!value) continue;
    const text = cellText(f, value);
    if (f.type === "choice" || f.type === "multi") {
      const valid = text.split("，").filter((v) => f.options?.includes(v));
      if (valid.length) cells[f.id] = cellWire(f, valid.join("，"));
    } else if (f.type === "relation") {
      const targets: string[] = JSON.parse(text);
      const ids = targets.filter(
        (id) =>
          f.targetTable !== table.id || table.rows.some((r) => r.id === id),
      );
      if (ids.length)
        cells[f.id] = cellWire(
          f,
          JSON.stringify(f.single ? ids.slice(0, 1) : ids),
        );
    } else cells[f.id] = value;
  }
  return { id: rowId, cells };
}

export function templateDetail(
  table: SheetResource,
  templateId: string,
  rowId: string,
): NoteResource | undefined {
  const t = table.recordTemplates?.find((t) => t.id === templateId);
  if (!t?.doc) return;
  if (table.detailMode === "off") throw Error("Record details are disabled");
  const doc = cloneBlock(t.doc);
  function replace(b: Block) {
    if (
      b.type === "resourceEmbed" &&
      b.attrs?.target === t!.sourceTable &&
      b.attrs.record === t!.sourceId
    ) {
      b.attrs.target = table.id;
      b.attrs.record = rowId;
    }
    b.content?.forEach(replace);
  }
  replace(doc);
  return {
    kind: "note",
    title: t.title,
    id: detailId(table.id, rowId),
    parent: null,
    revision: 0,
    detailOf: { table: table.id, row: rowId },
    doc,
  };
}

// Restoring content must not reinstate a previously revoked publishing grant.
// Version recovery restores content without rolling back grants or replaying runs.
export function preserveAutomation(previous: Resource, restored: Resource) {
  restored.workflows = previous.workflows;
  restored.workflowRuns = previous.workflowRuns;
  if (previous.kind === "table" && restored.kind === "table") {
    restored.rules = previous.rules;
    restored.runs = previous.runs;
    preserveRecordSchedules(previous, restored);
  }
}
export function preserveRecordSchedules(
  previous: SheetResource,
  restored: SheetResource,
) {
  if (!restored.recordTemplates) return;
  const active = new Map(
    previous.recordTemplates?.filter((t) => t.schedule).map((t) => [t.id, t]),
  );
  restored.recordTemplates = restored.recordTemplates.map((t) => {
    const old = active.get(t.id);
    if (old) return structuredClone(old);
    const copy = { ...t };
    delete copy.schedule;
    return copy;
  });
}
