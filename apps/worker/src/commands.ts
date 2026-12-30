import { markdownBlocks } from "@luma/contracts/migration";
import { replaceNoteText } from "./note-replace";
import {
  editedClipDoc, clipText,
  cloneBlock,
  validJournal,
  validHistoryRule,
  boardSchema,
  boardModel,
  columnLimits,
} from "@luma/contracts";
import { checkMap } from "@luma/contracts";
import { editRange, writeSheet, insertFieldOrder } from "@luma/contracts";
import {
  changeSchedule,
  defaultSchedule,
  validateSchedule,
} from "@luma/contracts";
import { validateCharts } from "@luma/contracts";
import { checkLayout } from "@luma/contracts";
import { visibleBlocks } from "@luma/contracts";
import { batchBlocks } from "@luma/contracts";
import { writeWidget } from "@luma/contracts";
import { container } from "@luma/contracts";
import { tombstone } from "@luma/contracts";
import {
  digest,
  assignRecord,
  setParent,
  removeRows,
  treeStats,
  treeEnabled,
  replaceIncoming,
  cellText,
  cellWire,
  duplicateFields,
  duplicateRecords,
  removeFields,
  initialFields,
  assignOptionColors,
  primaryField,
  readSheet,
  selectRows,
  scalar,
  type Block,
  type Field,
  type Resource,
  type SheetResource,
  type TableView,
} from "@luma/contracts";
import { aggregate, calculate, inspectFormula } from "@luma/formula";
import { publish, validateFlow } from "@luma/automation";
import type { Command } from "./operations";

function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid operation");
}
export function block(
  text: string,
  type = "paragraph",
  level = 2,
  block_id: string = crypto.randomUUID(),
): Block {
  const content: Block[] =
    type === "blockquote"
      ? [block(text)]
      : text
        ? [{ type: "text", text }]
        : [];
  return {
    type,
    attrs: { block_id, ...(type === "heading" ? { level } : {}) },
    content,
  };
}
export function validateFields(table: SheetResource, all: Resource[]) {
  const fields = table.fields ?? initialFields;
  check(new Set(fields.map((f) => f.title)).size === fields.length);
  for (const f of fields) {
    if (f.statusGroups)
      check(f.type === "choice" && f.options?.length === f.statusGroups.length);
    if (f.type === "choice" || f.type === "multi") {
      const values = f.options ?? [];
      check(new Set(values).size === values.length);
      if (!f.optionIds) f.optionIds = values.map(() => crypto.randomUUID());
      check(
        f.optionIds.length === values.length &&
          new Set(f.optionIds).size === values.length,
      );
      if (f.defaultValue) f.defaultValue = scalar(f, f.defaultValue);
    }
    if (f.type === "button")
      check(
        table.workflows?.some(
          (w) => w.id === f.flowId && w.live?.trigger === "manual",
        ),
      );
    if (f.sparkline !== undefined)
      check(f.type === "text" && (!f.sparkline || (!f.system && !f.multiline)));
    if (f.checkDisplay) check(f.type === "check" && !f.system);
    if (f.display) check(f.type === "number" && !f.system);
    if (f.defaultValue && f.type === "number") scalar(f, f.defaultValue);
    if (f.type === "formula") {
      const report = inspectFormula(f.formula ?? "", fields, f.id);
      check(!report.error);
      f.dependencies = report.refs;
    }
    if (f.type === "relation")
      check(
        [table, ...all].some(
          (r) => r.kind === "table" && !r.deleted && r.id === f.targetTable,
        ),
      );
    if (f.type === "lookup") {
      const rel = fields.find(
        (g) => g.id === f.relation && g.type === "relation",
      );
      const target = [table, ...all].find(
        (r) => r.id === rel?.targetTable && !r.deleted,
      );
      check(
        target?.kind === "table" &&
          (target.fields ?? initialFields).some((g) => g.id === f.targetField),
      );
    }
  }
}
function validateView(v: TableView, fields: Field[]) {
  if (v.layout === "map") checkMap(v, fields);
  if (v.schedule) validateSchedule(v.schedule, fields);
  if (v.layout === "timeline" || v.layout === "gantt")
    check(v.schedule || defaultSchedule(fields));
  if (v.charts) validateCharts(v.charts, fields);
  for (const rule of v.highlights ?? [])
    if (rule.mode === "scale")
      check(fields.some((f) => f.id === rule.target && f.type === "number"));
  if (v.treeMetric)
    check(
      fields.some(
        (f) => f.id === v.treeMetric && ["number", "formula"].includes(f.type),
      ),
    );
  const refs = [
    ...(v.columnGroups ?? []).flatMap((g) => g.fields),
    ...(v.highlights ?? []).flatMap((r) => [
      r.target,
      ...r.conditions.map((c) => c.field),
    ]),
    ...(v.hidden ?? []),
    ...(v.order ?? []),
    v.group,
    v.subgroup,
    v.layoutField,
    v.treeMetric,
    ...[
      ...(v.conditions ?? []),
      ...(v.extraConditions ?? []),
      ...(v.sorts ?? []),
    ].map((c) => c.field),
  ];
  check(refs.every((k) => !k || fields.some((f) => f.id === k)));
  if (v.layout === "board" || v.layout === "calendar")
    check(
      fields.some(
        (f) =>
          f.id === v.layoutField &&
          f.type === (v.layout === "board" ? "choice" : "date"),
      ),
    );
}
export function views(t: SheetResource): TableView[] {
  return (
    t.views ?? [{ id: "default", title: "默认视图", filter: "", sort: false }]
  );
}
export function query(
  table: SheetResource,
  q: Extract<Command, { action: "query_records" }>,
  all: Resource[],
) {
  const t = readSheet(table),
    fields = t.fields ?? initialFields;
  const saved = views(table).find((v) => v.id === q.viewId);
  if (q.viewId) check(saved);
  const view = {
    id: "query",
    title: "",
    filter: "",
    sort: false,
    ...saved,
    conditions: q.conditions ?? saved?.conditions,
    matchAny: q.matchAny ?? saved?.matchAny,
    sorts: q.sorts ?? saved?.sorts,
  };
  validateView(view, fields);
  const computed = calculate(t, all);
  const rows = selectRows(
    computed,
    fields,
    view,
    (row, id) => row.cells[id] ?? "",
  );
  const page = rows.slice(q.offset, q.offset + q.limit);
  // A page must not change the denominator of an average.
  const totals = q.stats && Object.fromEntries(
    Object.entries(q.stats).map(([field, mode]) => {
      check(fields.some((f) => f.id === field && f.type === "number"));
      return [field, aggregate(rows.map((row) => row.cells[field] ?? ""), mode)];
    }),
  );
  const stats = treeEnabled(view)
    ? treeStats(computed, view.treeMetric, view.treeAverage)
    : undefined;
  return {
    id: t.id,
    revision: t.revision,
    fields,
    total: rows.length,
    rows: page,
    ...(totals ? { stats: totals } : {}),
    ...(stats
      ? {
          treeStats: Object.fromEntries(
            page.map((r) => [r.id, stats.get(r.id)]),
          ),
        }
      : {}),
  };
}
export function attachments(item: Resource, remove?: string) {
  const files = new Map<string, string>();
  if (item.kind === "note") {
    const visit = (b: Block) => {
      if (!b.content) return;
      b.content = b.content.filter((n) => {
        if (n.type === "resourceEmbed" && typeof n.attrs?.asset === "string") {
          files.set(n.attrs.asset, String(n.attrs.title));
          return n.attrs.asset !== remove;
        }
        visit(n);
        return true;
      });
    };
    visit(item.doc);
    if (!item.doc.content?.length) item.doc.content = [block("")];
  }
  if (item.kind === "table")
    for (const f of item.fields ?? [])
      if (f.type === "attachment")
        for (const row of item.rows) {
          const list: string[] = JSON.parse(
              cellText(f, row.cells[f.id]) || "[]",
            ),
            keep: string[] = [];
          for (let i = 0; i < list.length; i += 2) {
            files.set(list[i], list[i + 1]);
            if (list[i] !== remove) keep.push(list[i], list[i + 1]);
          }
          if (keep.length !== list.length)
            row.cells[f.id] = keep.length
              ? cellWire(f, JSON.stringify(keep))
              : "";
        }
  if (remove) check(files.has(remove));
  return Array.from(files, ([id, name]) => ({ id, name }));
}
import { changeReminder } from "@luma/contracts";
export function modify(item: Resource, c: Command, all: Resource[]) {
  switch (c.action) {
    case "replace_note_text":
      check(item.kind === "note");
      return replaceNoteText(item, c);
    case "reset_board_layout":
    case "edit_board_tiles": {
      check(
        item.kind === "note" &&
          !item.pageStyle?.locked &&
          item.pageStyle?.board,
      );
      const board = item.pageStyle.board;
      const tiles = board.tiles.slice();
      if (c.action === "reset_board_layout") {
        board.tiles = boardModel().template(0, []).tiles;
      } else {
        for (const edit of c.edits) {
          if (edit.op === "add") {
            check(
              !tiles.some((t) => t.id === edit.tile.id) &&
                (edit.index ?? tiles.length) <= tiles.length,
            );
            tiles.splice(edit.index ?? tiles.length, 0, edit.tile);
          } else {
            const index = tiles.findIndex((t) => t.id === edit.tileId);
            check(index >= 0);
            const [before] = tiles.splice(index, 1);
            if (edit.op === "update") {
              check((edit.index ?? index) <= tiles.length);
              tiles.splice(edit.index ?? index, 0, {
                ...before,
                ...edit.patch,
              });
            }
          }
        }
        board.tiles = tiles;
      }
      item.pageStyle.board = boardSchema.parse(board);
      return { board };
    }
    case "fit_columns": {
      check(item.kind === "table");
      const table = readSheet(item);
      const fields = table.fields ?? initialFields;
      const saved = views(item),
        view = saved.find((v) => v.id === c.viewId);
      check(
        view &&
          !view.locked &&
          !view.readOnly &&
          (!view.layout || view.layout === "grid"),
      );
      const hidden = new Set([
        ...(view.hidden ?? []),
        ...(view.columnGroups ?? [])
          .filter((g) => g.collapsed)
          .flatMap((g) => g.fields),
      ]);
      const selected = fields.filter(
        (f) => !hidden.has(f.id) && (!c.fieldIds || c.fieldIds.includes(f.id)),
      );
      check(
        selected.length &&
          (!c.fieldIds || selected.length === c.fieldIds.length),
      );
      const titles = new Map(all.map((r) => [r.id, r.title]));
      const byId = new Map(fields.map((f) => [f.id, f]));
      function display(row: { cells: Record<string, string> }, key: string) {
        const value = row.cells[key] ?? "";
        return byId.get(key)?.type === "note"
          ? (titles.get(value) ?? "")
          : value;
      }
      const rows = selectRows(calculate(table, all), fields, view, display);
      // Workers have no canvas. Estimate the same bounded widths in CSS pixels.
      function measure(value: string, cap: number) {
        let width = 0,
          max = 0;
        for (const char of value) {
          if (char === "\n") {
            max = Math.max(max, width);
            width = 0;
          } else width += char.codePointAt(0)! > 255 ? 14 : 8;
          if (width >= cap) return cap;
        }
        return Math.max(max, width);
      }
      const widths: Record<string, number> = {};
      for (const f of selected) {
        const [min, max] = columnLimits(f);
        let width = Math.max(min, measure(f.title, max) + 40);
        for (const row of rows) {
          if (width >= max) break;
          width = Math.max(
            width,
            measure(cellText(f, display(row, f.id)), max) + 28,
          );
        }
        widths[f.id] = Math.min(width, max);
      }
      view.widths = { ...view.widths, ...widths };
      item.views = saved;
      return { viewId: view.id, widths };
    }
    case "set_detail_layout":
      check(item.kind === "table");
      item.detailLayout = checkLayout(item, c.layout);
      return { layout: item.detailLayout };
    case "batch_blocks": {
      check(item.kind === "note" && !item.pageStyle?.locked);
      item.doc.content = batchBlocks(
        item.doc.content ?? [],
        c.blockIds,
        c.operation,
      );
      return { blockIds: item.doc.content.map((b) => b.attrs?.block_id) };
    }
    case "write_note_widget":
      return writeWidget(item, c.widget, c.blockId, c.index);
    case "change_reminder":
      item.reminders = changeReminder(item, c.patch, c.mutationId);
      return;
    case "update_resource":
      if (c.collection || c.collectionText !== undefined) {
        if (item.kind !== "note" || !item.collection) throw Error("非收集条目");
        const original = item.collection.original;
        const meta = { ...(c.collection ?? item.collection) };
        // Only the first body edit creates a snapshot. Never accept a replacement from a client.
        delete meta.original;
        if (original !== undefined) meta.original = original;
        if (c.collectionText !== undefined) {
          check(!item.pageStyle?.locked);
          meta.original ??= clipText(item.doc).trim();
          item.doc = editedClipDoc(item.doc,c.collectionText,line=>block(line));
        }
        item.collection = meta;
      }
      check(!item.detailOf);
      for (const key of ["parent", "favorite", "order", "title"] as const)
        if (c[key] !== undefined) Object.assign(item, { [key]: c[key] });
      if (c.parent)
        check(all.some((p) => p.id === c.parent && !p.deleted && container(p)));
      return;
    case "purge_resource": {
      check(
        item.deleted &&
          item.title === c.confirmTitle &&
          !all.some((r) => r.parent === item.id && !r.purged),
      );
      check(!all.some((r) => r.detailOf?.table === item.id && !r.purged));
      const cleared = tombstone(item);
      for (const key of Object.keys(item)) Reflect.deleteProperty(item, key);
      Object.assign(item, cleared);
      return;
    }
    case "trash_resource":
      check(!item.detailOf);
      item.deleted = true;
      return;
    case "restore_resource":
      check(item.deleted);
      delete item.deleted;
      return;
    case "replace_note":
      check(item.kind === "note");
      item.doc = {
        type: "doc",
        content:
          c.format === "markdown"
            ? markdownBlocks(c.text).map(cloneBlock)
            : c.text.split("\n").map((line) => block(line)),
      };
      return;
    case "move_block": {
      check(item.kind === "note");
      const nodes = item.doc.content ?? [];
      const index = nodes.findIndex(
        (n, i) => (n.attrs?.block_id ?? "index-" + i) === c.blockId,
      );
      check(index >= 0 && c.index < nodes.length);
      nodes.splice(c.index, 0, ...nodes.splice(index, 1));
      return;
    }
    case "insert_block":
    case "update_block":
    case "delete_block": {
      check(item.kind === "note");
      const nodes = (item.doc.content ??= []);
      const pos =
        c.action === "insert_block"
          ? (c.index ?? nodes.length)
          : nodes.findIndex(
              (b, i) => (b.attrs?.block_id ?? "index-" + i) === c.blockId,
            );
      check(pos >= 0 && pos <= nodes.length);
      if (c.action === "delete_block") {
        nodes.splice(pos, 1);
        if (!nodes.length) nodes.push(block(""));
        return;
      }
      const node = block(
        c.text,
        c.type,
        c.level,
        c.action === "update_block" ? c.blockId : undefined,
      );
      nodes.splice(pos, c.action === "insert_block" ? 0 : 1, node);
      return { blockId: node.attrs!.block_id };
    }
    case "set_table_options": {
      check(
        item.kind === "table" && (c.primary || c.detailMode || c.viewOrder),
      );
      if (c.primary) {
        check(
          (item.fields ?? initialFields).some(
            (f) =>
              f.id === c.primary &&
              ["text", "url", "date", "number", "choice"].includes(f.type),
          ),
        );
        item.primary = c.primary;
      }
      if (c.detailMode) item.detailMode = c.detailMode;
      if (c.viewOrder) {
        const current = views(item);
        check(
          c.viewOrder.length === current.length &&
            new Set(c.viewOrder).size === current.length,
        );
        item.views = c.viewOrder.map((key) => {
          const view = current.find((v) => v.id === key);
          check(view);
          return view;
        });
      }
      return {
        primary: primaryField(item).id,
        detailMode: item.detailMode ?? "on_demand",
        viewOrder: views(item).map((v) => v.id),
      };
    }
    case "save_rule":
    case "delete_rule": {
      check(item.kind === "table");
      const rules = (item.rules ??= []);
      const index = rules.findIndex((r) => r.id === c.ruleId);
      if (c.ruleId) check(index >= 0);
      if (c.action === "delete_rule") {
        rules.splice(index, 1);
        return { ruleId: c.ruleId };
      }
      const simple = (item.fields ?? initialFields).filter(
        (f) =>
          !f.system &&
          !["formula", "attachment", "relation", "note", "lookup"].includes(
            f.type,
          ),
      );
      const target = simple.find((f) => f.id === c.rule.target);
      if (c.rule.journal)
        check(validJournal(c.rule, item.fields ?? initialFields));
      else {
        check(target && simple.some((f) => f.id === c.rule.watch));
        if (c.rule.value === "@history")
          check(validHistoryRule(c.rule, simple));
        scalar(target, c.rule.value === "@today" ? "2026-01-01" : c.rule.value);
      }
      const rule = { ...c.rule, id: c.ruleId ?? c.mutationId };
      if (index < 0) rules.push(rule);
      else rules[index] = rule;
      return { ruleId: rule.id };
    }
    case "set_rule_enabled": {
      check(item.kind === "table");
      const rule = item.rules?.find((r) => r.id === c.ruleId);
      check(rule);
      rule.enabled = c.enabled;
      return { ruleId: rule.id };
    }
    case "update_workflow":
    case "publish_workflow":
    case "set_workflow_enabled":
    case "run_workflow":
    case "delete_workflow": {
      const flow = item.workflows?.find((f) => f.id === c.flowId);
      check(flow);
      if (c.action === "delete_workflow")
        item.workflows = item.workflows!.filter((f) => f !== flow);
      if (c.action === "update_workflow") {
        check(!validateFlow(c.definition, item, all));
        flow.draft = c.definition;
      }
      if (c.action === "publish_workflow") {
        check(flow.draft && !validateFlow(flow.draft, item, all));
        item.workflows = item.workflows!.map((f) =>
          f === flow ? publish(flow) : f,
        );
      }
      if (c.action === "set_workflow_enabled") {
        check(flow.live && (!c.enabled || !validateFlow(flow.live, item, all)));
        flow.enabled = c.enabled;
      }
      if (c.action === "run_workflow" && c.recordId)
        check(
          item.kind === "table" && item.rows.some((r) => r.id === c.recordId),
        );
      if (c.action === "run_workflow")
        check(
          flow.live &&
            flow.enabled &&
            flow.live.trigger === "manual" &&
            !validateFlow(flow.live, item, all),
        );
      return { flowId: flow.id };
    }
    case "set_image_style": {
      check(item.kind === "note" && !item.pageStyle?.locked);
      const node = visibleBlocks(item.doc).find(
        (n) => n.type === "resourceEmbed" && n.attrs?.block_id === c.blockId,
      );
      check(node?.attrs?.asset);
      node.attrs.imageStyle = c.style;
      return { blockId: c.blockId };
    }
    case "complete_attachment":
    case "upload_attachment": {
      const assetId =
        c.action === "complete_attachment" ? c.assetId : digest(c.data);
      if (c.repairAssetId) {
        check(
          !c.replaceBlockId &&
            assetId === c.repairAssetId &&
            attachments(structuredClone(item)).some((a) => a.id === assetId),
        );
        return { assetId };
      }
      if (c.replaceBlockId) {
        check(item.kind === "note" && !item.pageStyle?.locked);
        const node = visibleBlocks(item.doc).find(
          (n) =>
            n.type === "resourceEmbed" &&
            n.attrs?.block_id === c.replaceBlockId,
        );
        check(node?.attrs?.asset);
        Object.assign(node.attrs, { asset: assetId, title: c.name });
        return { assetId, blockId: c.replaceBlockId };
      }
      if (item.kind === "note")
        (item.doc.content ??= []).push({
          type: "resourceEmbed",
          attrs: {
            title: c.name,
            asset: assetId,
            block_id: crypto.randomUUID(),
          },
        });
      else {
        check(item.kind === "table");
        const row = item.rows.find((r) => r.id === c.recordId),
          f = item.fields?.find(
            (f) => f.id === c.fieldId && f.type === "attachment",
          );
        check(row && f);
        row.cells[f.id] = cellWire(
          f,
          JSON.stringify([
            ...JSON.parse(cellText(f, row.cells[f.id]) || "[]"),
            assetId,
            c.name,
          ]),
        );
      }
      return { assetId };
    }
    case "remove_attachment":
      attachments(item, c.assetId);
      return;
  }
  check(item.kind === "table");
  const fields = (item.fields ??= structuredClone(initialFields));
  switch (c.action) {
    case "comment_record": {
      const row = item.rows.find((r) => r.id === c.recordId);
      check(row);
      const comments = (row.comments ??= []);
      const old = comments.find((x) => x.id === c.commentId);
      check(!c.commentId || old);
      const now = new Date().toISOString();
      if (c.remove) {
        check(old);
        row.comments = comments.filter((x) => x !== old);
      } else {
        check(c.text);
        if (old) {
          old.text = c.text;
          old.updatedAt = now;
        } else {
          check(comments.length < 500);
          comments.push({
            id: c.mutationId,
            author: "owner",
            text: c.text,
            createdAt: now,
          });
        }
      }
      return { commentId: c.commentId ?? c.mutationId };
    }
    case "edit_range": {
      const sheet = readSheet(item);
      const plan = editRange(sheet.rows, fields, c, c.operation);
      if (plan.addedFields.length) {
        fields.push(...plan.addedFields);
        validateFields(item, all);
      }
      item.rows = writeSheet(
        { ...sheet, fields, rows: plan.rows },
        { op: "command", label: "edit_range" },
      )[0].rows;
      return {
        count: plan.changes.length,
        added: plan.added,
        ...(plan.addedFields.length ? { addedFields: plan.addedFields } : {}),
      };
    }
    case "schedule_task":
    case "reschedule_tasks": {
      const view = item.views?.find((v) => v.id === c.viewId);
      check(view && (view.layout === "timeline" || view.layout === "gantt"));
      const settings = view.schedule ?? defaultSchedule(fields);
      check(settings);
      const result = changeSchedule(
        item,
        view,
        settings,
        c.action === "schedule_task" ? c.task : undefined,
      );
      Object.assign(item, result.table);
      return { changed: result.changed };
    }
    case "create_child_record": {
      const recordId = crypto.randomUUID();
      assignRecord(item, recordId, c.cells, true);
      item.rows = setParent(item.rows, recordId, c.parentId);
      return { recordId };
    }
    case "set_record_parent": {
      item.rows = setParent(item.rows, c.recordId, c.parentId);
      return { recordId: c.recordId };
    }
    case "move_record": {
      const at = item.rows.findIndex((r) => r.id === c.recordId);
      check(at >= 0 && c.index < item.rows.length);
      item.rows.splice(c.index, 0, ...item.rows.splice(at, 1));
      return;
    }
    case "set_inverse_links": {
      const f = fields.find((f) => f.id === c.fieldId);
      const dest = [item, ...all].find((t) => t.id === f?.targetTable);
      check(dest?.kind === "table");
      item.rows = replaceIncoming(
        item,
        c.fieldId,
        dest,
        c.targetRecordId,
        c.sourceIds,
        c.allowReassign,
      ).rows;
      return { recordIds: c.sourceIds };
    }
    case "set_links": {
      const r = item.rows.find((r) => r.id === c.recordId),
        f = fields.find((f) => f.id === c.fieldId);
      check(
        f && r && !f.inverse && new Set(c.targets).size === c.targets.length,
      );
      if (f.type === "note") {
        check(
          c.targets.length <= 1 &&
            c.targets.every((k) =>
              all.some((n) => n.id === k && n.kind === "note" && !n.deleted),
            ),
        );
        r.cells[f.id] = c.targets[0] ?? "";
      } else {
        const dest = all.find((t) => t.id === f.targetTable && !t.deleted);
        check(
          f.type === "relation" &&
            dest?.kind === "table" &&
            (!f.single || c.targets.length <= 1) &&
            c.targets.every((k) => dest.rows.some((row) => row.id === k)),
        );
        r.cells[f.id] = c.targets.length
          ? cellWire(f, JSON.stringify(c.targets))
          : "";
      }
      return;
    }
    case "delete_record":
    case "batch_records": {
      const ids: string[] = [];
      for (const change of c.action === "batch_records"
        ? c.changes
        : [{ op: "delete" as const, recordId: c.recordId }]) {
        const rowId = change.recordId ?? crypto.randomUUID();
        if (change.op === "delete") {
          const pos = item.rows.findIndex((r) => r.id === rowId);
          check(pos >= 0);
          item.rows = removeRows(item.rows, new Set([rowId]));
        } else {
          assignRecord(item, rowId, change.cells, change.op === "insert");
          if (change.op === "insert" && change.beforeRecordId) {
            const index = item.rows.findIndex(
              (r) => r.id === change.beforeRecordId,
            );
            check(index >= 0 && index < item.rows.length - 1);
            item.rows.splice(index, 0, item.rows.pop()!);
          }
        }
        ids.push(rowId);
      }
      return { recordIds: ids };
    }
    case "create_view":
    case "update_view":
    case "delete_view": {
      const views = (item.views ??= [
        { id: "default", title: "默认视图", filter: "", sort: false },
      ]);
      const viewId = c.action === "delete_view" ? c.viewId : c.view.id;
      const pos = views.findIndex((v) => v.id === viewId);
      check(c.action === "create_view" ? pos < 0 : pos >= 0);
      if (c.action === "delete_view") {
        check(
          views.length > 1 &&
            viewId !== "default" &&
            !views[pos].locked &&
            !views[pos].readOnly,
        );
        views.splice(pos, 1);
      } else {
        validateView(c.view, fields);
        check(!views.some((v) => v.id !== viewId && v.title === c.view.title));
        if (pos < 0) views.push(c.view);
        else views[pos] = c.view;
      }
      return { viewId };
    }
    case "apply_formula": {
      const draft = item.formulaDrafts?.find((d) => d.id === c.draftId);
      check(draft);
      fields.push({
        id: draft.id,
        title: draft.title,
        type: "formula",
        formula: draft.formula,
      });
      item.formulaDrafts = item.formulaDrafts!.filter((d) => d !== draft);
      validateFields(item, all);
      return { fieldId: draft.id };
    }
    case "duplicate_records": {
      const { rows, copySources } = duplicateRecords(item.rows, c.recordIds);
      item.rows = rows;
      return { copySources };
    }
    case "duplicate_fields":
    case "delete_fields":
    case "delete_field": {
      if (c.action === "delete_field")
        Object.assign(item, removeFields(item, all, [c.fieldId]));
      else {
        const view = views(item).find((v) => v.id === c.viewId);
        check(view && !view.locked && !view.readOnly);
        if (c.action === "delete_fields")
          Object.assign(item, removeFields(item, all, c.fieldIds));
        else {
          const next = duplicateFields(item, view, c.fieldIds);
          Object.assign(item, next);
          validateFields(item, all);
          return {
            fieldIds: next.fields.slice(fields.length).map((f) => f.id),
          };
        }
      }
      for (const v of item.views ?? []) validateView(v, item.fields!);
      return;
    }
    case "create_field":
    case "update_field": {
      const f = c.field,
        idx = fields.findIndex((g) => g.id === f.id);
      if (c.action === "create_field") {
        check(idx < 0);
        if (c.position) {
          const list = views(item);
          const view = list.find((v) => v.id === c.position!.viewId);
          check(view && !view.readOnly && !view.locked);
          view.order = insertFieldOrder(
            fields,
            view.order,
            c.position.beforeFieldId,
            f.id,
          );
          item.views = list;
        }
        assignOptionColors(f);
        fields.push(f);
      } else {
        check(idx >= 0);
        const old = fields[idx];
        // Older filters and highlights may still contain the old labels.
        if (old.optionIds && item.views && old.type === f.type) {
          const schema = readSheet({ ...item, rows: [] });
          item.views = writeSheet(schema, {
            op: "command",
            label: "选项重命名",
          })[0].views;
        }
        assignOptionColors(f, old);
        if (["choice", "multi"].includes(f.type) && !f.optionIds)
          f.optionIds = f.options?.map(
            (label) =>
              old.optionIds?.[old.options?.indexOf(label) ?? -1] ??
              crypto.randomUUID(),
          );
        for (const r of item.rows) {
          const val = r.cells[f.id];
          if (!val) continue;
          if (f.display) scalar(f, val);
          if (old.type !== f.type)
            r.cells[f.id] = cellWire(f, scalar(f, cellText(old, val)));
          else if (["choice", "multi"].includes(f.type))
            r.cells[f.id] = cellWire(
              f,
              scalar(f, cellText(f, cellWire(old, cellText(old, val)))),
            );
        }
        fields[idx] = f;
      }
      validateFields(item, all);
      for (const v of item.views ?? []) validateView(v, fields);
      return { fieldId: f.id };
    }
    default:
      throw Error("Unsupported action");
  }
}
