import {
  applyRules,
  appendJournals,
  assignRecord,
  cellText,
  cellWire,
  clean,
  definitionSchema,
  digest,
  initialFields,
  readSheet,
  scalar,
  type Definition,
  type Flow,
  type FlowRun,
  type Resource,
  type Row,
  type SheetResource,
} from "@luma/contracts";
import {
  calculate,
  clock,
  evaluate,
  inspectFormula,
  toValue,
  renderValue,
  type Value,
} from "@luma/formula";

export function publish(flow: Flow): Flow {
  if (!flow.draft) throw Error("draft");
  return clean({
    id: flow.id,
    version: flow.version + 1,
    enabled: true,
    live: definitionSchema.parse(flow.draft),
    history: flow.live
      ? [
          { version: flow.version, definition: flow.live },
          ...(flow.history ?? []),
        ].slice(0, 20)
      : flow.history,
  });
}
const fields = (source: Resource) =>
  source.kind === "table"
    ? (source.fields ?? initialFields)
    : [{ id: "title", title: "标题", type: "text" as const }];
const supported = (field: ReturnType<typeof fields>[number]) =>
  !field.system &&
  !["relation", "lookup", "formula", "attachment", "note"].includes(field.type);
export function writable(source: Resource) {
  return source.kind === "table" ? fields(source).filter(supported) : [];
}
export function validateFlow(
  def: Definition,
  source: Resource,
  items: Resource[],
) {
  if (!definitionSchema.safeParse(def).success) return "invalid";
  const cols = fields(source);
  if (source.kind !== "table" && source.kind !== "note") return "source";
  if (
    (source.kind === "note" &&
      !["document", "daily", "manual"].includes(def.trigger)) ||
    (source.kind === "table" && def.trigger === "document")
  )
    return "trigger";
  if (
    def.trigger === "change" &&
    !cols.some(
      (f) => f.id === def.watch && !["formula", "lookup"].includes(f.type),
    )
  )
    return "watch";
  if (
    def.trigger === "daily" &&
    def.dateField &&
    !cols.some((f) => f.id === def.dateField && f.type === "date")
  )
    return "watch";
  if (def.trigger === "enter" && !def.condition?.trim()) return "condition";
  try {
    clock(new Date(), def.zone);
  } catch {
    return "zone";
  }
  for (const expr of [
    def.condition,
    ...def.actions.flatMap((a) => [a.when, a.expression ? a.value : undefined]),
  ]) {
    if (expr && inspectFormula(expr, cols).error) return "formula";
  }
  if (
    [
      def.weekdaysOnly || undefined,
      def.weekday,
      def.monthday,
      def.interval,
    ].filter((v) => v !== undefined).length > 1
  )
    return "interval";
  const external = def.actions.some(
    (a) => a.kind === "http" || a.kind === "ai",
  );
  if (
    external &&
    (def.actions.length > 4 ||
      def.actions.some((a) => a.kind !== "http" && a.kind !== "ai"))
  )
    return "external";
  if (
    def.interval &&
    (def.trigger !== "daily" ||
      def.weekday !== undefined ||
      def.monthday !== undefined ||
      def.dateField)
  )
    return "interval";
  for (const a of def.actions) {
    if (a.kind === "http" || a.kind === "ai") {
      const x = a.external;
      if (
        !x ||
        !["manual", "daily"].includes(def.trigger) ||
        source.kind !== "table" ||
        (def.actions.length > 1 && !!a.when) ||
        def.cascade ||
        a.expression
      )
        return "external";
      if (a.kind === "http" ? !x.connection : !x.summary || x.outputs.length)
        return "connection";
      if (!x.outputs.length && !x.summary) return "destination";
      if (
        new Set(x.inputs.map((i) => i.key)).size !== x.inputs.length ||
        x.inputs.some(
          (i) =>
            !cols.some(
              (f) =>
                f.id === i.field &&
                !f.system &&
                !["formula", "lookup", "attachment", "button"].includes(f.type),
            ),
        )
      )
        return "input";
      if (
        new Set(x.outputs.map((o) => o.field)).size !== x.outputs.length ||
        x.outputs.some(
          (o) =>
            !writable(source).some(
              (f) => f.id === o.field && f.type !== "button",
            ),
        )
      )
        return "destination";
      if (
        x.summary &&
        !cols.some(
          (f) =>
            f.id === x.summary?.field &&
            ["note", "text"].includes(f.type) &&
            !f.system,
        )
      )
        return "destination";
    }
    if (a.snapshot) {
      const h = a.snapshot,
        dest = items.find((r) => r.id === h.table && !r.deleted && !r.detailOf);
      if (
        !["ai", "http"].includes(a.kind) ||
        !a.external ||
        !external ||
        dest?.kind !== "table" ||
        dest.id === source.id ||
        !writable(dest).some((f) => f.id === h.date && f.type === "date") ||
        new Set([h.date, ...h.fields.map((m) => m.to)]).size !==
          h.fields.length + 1 ||
        h.fields.some(
          (m) =>
            !cols.some(
              (f) =>
                f.id === m.from &&
                !["button", "formula", "lookup", "attachment"].includes(f.type),
            ) ||
            !writable(dest).some((f) => f.id === m.to && f.type !== "button"),
        )
      )
        return "snapshot";
    }
    const dest =
      a.kind === "set"
        ? source
        : items.find((i) => i.id === a.resource && !i.deleted && !i.detailOf);
    if (a.kind === "append" && (dest?.kind !== "note" || dest.id === source.id))
      return "destination";
    if (a.kind === "insert" && dest?.id === source.id) return "destination";
    if (a.expression && !a.value.trim()) return "formula";
    if (a.kind === "set" || a.kind === "insert") {
      const field = dest && writable(dest).find((f) => f.id === a.field);
      if (!field) return "destination";
      if (!a.expression)
        try {
          scalar(field, a.value);
        } catch {
          return "value";
        }
    }
  }
  return "";
}
export type Trigger = {
  origin: "web" | "api" | "mcp" | "manual" | "daily" | "preview";
  now?: string;
  flow?: string;
  recordId?: string;
  event?: string;
};
export function plan(
  previous: Resource,
  source: Resource,
  all: Resource[],
  trigger: Trigger,
) {
  const now = trigger.now ?? new Date().toISOString();
  const event = trigger.event ?? crypto.randomUUID();
  const world = new Map(all.map((i) => [i.id, i]));
  world.set(source.id, source);
  const ancestors = new Map(world);
  for (const item of ancestors.values()) {
    let parent = item.parent;
    const seen = new Set<string>();
    while (parent) {
      const p = ancestors.get(parent);
      if (!p) break;
      if (seen.has(parent) || p.deleted) {
        world.delete(item.id);
        break;
      }
      seen.add(parent);
      parent = p.parent;
    }
  }
  if (!world.has(source.id)) return { item: source, related: [], runs: [] };
  const changed = new Map<string, Resource>();
  const runs: FlowRun[] = [];
  function process(before: Resource, initial: Resource, chain: string[]) {
    if (
      runs.length >= 100 ||
      initial.deleted ||
      !initial.workflows?.length ||
      !(initial.kind === "note" || initial.kind === "table")
    )
      return;
    const prefix = chain.length === 0 ? trigger.flow : undefined;
    const list = initial.workflows.filter(
      (f) =>
        f.enabled &&
        f.live &&
        (!prefix || prefix === f.id) &&
        !chain.includes(f.id),
    );
    if (!list.length) return;
    const prior = new Map(
      (before.kind === "table"
        ? before.rows
        : [{ id: before.id, cells: { title: before.title } }]
      ).map((r) => [r.id, r]),
    );
    for (const flow of list) {
      const current = world.get(initial.id) ?? initial;
      const cols = fields(current);
      const sheet = current.kind === "table" ? current : undefined;
      const rows = sheet
        ? sheet.rows
        : [{ id: current.id, cells: { title: current.title } }];

      if (runs.length >= 100) return;
      const def = flow.live!;
      const preview = trigger.origin === "preview" && !chain.length;
      if (!preview) {
        if (
          prefix
            ? def.trigger !== trigger.origin
            : ["manual", "daily"].includes(def.trigger)
        )
          continue;
        if (
          def.trigger === "document" &&
          before.kind === "note" &&
          current.kind === "note" &&
          before.title === current.title &&
          digest(before.doc) === digest(current.doc)
        )
          continue;
      }
      const snapshot = [...world.values()];
      const run: FlowRun = {
        id: digest([event, current.id, flow.id, flow.version, chain]),
        flow: flow.id,
        event,
        version: flow.version,
        name: def.name,
        origin: trigger.origin,
        revision: current.revision,
        at: now,
        count: 0,
        changes: [],
      };
      if (current.workflowRuns?.some((r) => r.id === run.id)) continue;
      const staged = new Map<string, Resource>();
      function edit(id: string) {
        const original = world.get(id);
        if (!original || original.deleted) throw Error("destination");
        if (!staged.has(id)) staged.set(id, structuredClone(original));
        return staged.get(id)!;
      }
      try {
        const invalid = validateFlow(def, current, snapshot);
        if (invalid) throw Error(invalid);
        const time = clock(new Date(now), def.zone);
        const day = new Date(time.today);
        if (
          def.trigger === "daily" &&
          !preview &&
          ((def.weekdaysOnly && [0, 6].includes(day.getUTCDay())) ||
            (def.weekday !== undefined && def.weekday !== day.getUTCDay()) ||
            (def.monthday !== undefined && def.monthday !== day.getUTCDate()))
        )
          continue;
        const typed = new Map<string, Value>(),
          priorTypes = new Map<string, Value>();
        const projected = (item: Resource) =>
          item.kind === "table"
            ? new Map(
                calculate(
                  readSheet(item),
                  snapshot,
                  "",
                  time,
                  undefined,
                  item === before ? priorTypes : typed,
                ).map((r) => [r.id, r]),
              )
            : undefined;
        let nextValues: Map<string, Row> | undefined,
          oldValues: Map<string, Row> | undefined;
        function evaluateRow(expr: string, row: Row, old = false) {
          if (old) oldValues ??= projected(before);
          else nextValues ??= projected(current);
          const values = (old ? oldValues : nextValues)?.get(row.id) ?? row;
          return evaluate(
            expr,
            (id) => {
              const v = values.cells[id] ?? "";
              if (/^#(REF!|CYCLE!|ERROR!|DIV\/0!|VALUE!)$/.test(v))
                throw Error(v);
              return (
                (old ? priorTypes : typed).get(row.id + ":" + id) ??
                toValue(
                  cols.find((f) => f.id === id),
                  v,
                )
              );
            },
            time,
          );
        }
        function matches(expr: string, row: Row, old = false) {
          const result = evaluateRow(expr, row, old);
          if (typeof result !== "boolean") throw Error("#VALUE!");
          return result;
        }
        let editable: Map<string, Row> | undefined;
        for (const row of rows) {
          if (!chain.length && trigger.recordId && row.id !== trigger.recordId)
            continue;
          if (
            def.trigger === "daily" &&
            def.dateField &&
            Date.parse(row.cells[def.dateField]) +
              (def.offsetDays ?? 0) * 86400000 !==
              day.getTime()
          )
            continue;
          const old = prior.get(row.id);
          if (!preview) {
            if (def.trigger === "create" && old) continue;
            if (
              def.trigger === "change" &&
              (!old || old.cells[def.watch!] === row.cells[def.watch!])
            )
              continue;
            if (
              def.trigger === "enter" &&
              old &&
              matches(def.condition!, old, true)
            )
              continue;
          }
          if (def.condition && !matches(def.condition, row)) continue;
          for (const [index, step] of def.actions.entries()) {
            if (step.when && !matches(step.when, row)) continue;
            const value = step.expression
              ? renderValue(evaluateRow(step.value, row))
              : step.value;
            const key = digest([run.id, row.id, index]);
            let target = current.id,
              field = step.kind as string,
              was = "";
            if (step.kind === "http" || step.kind === "ai") {
              if (index > 0) continue; // One queue entry per row. Later steps use the previous step’s output.
              if (run.changes.length >= 20) throw Error("limit");
              target = "external";
              field = step.external!.connection ?? "AI";
            } else if (step.kind === "set" || step.kind === "insert") {
              target = step.kind === "set" ? current.id : step.resource!;
              const t = edit(target);
              if (t.kind !== "table") throw Error("destination");
              const col = fields(t).find((f) => f.id === step.field)!;
              field = col.title;
              if (step.kind === "set") {
                editable ??= new Map(t.rows.map((r) => [r.id, r]));
                const dest = editable.get(row.id)!;
                was = cellText(col, dest.cells[col.id] ?? "");
                dest.cells[col.id] = cellWire(col, scalar(col, value));
              } else assignRecord(t, key, { [col.id]: value }, true);
            } else if (
              step.kind === "notify" ||
              step.kind === "remind" ||
              step.kind === "cancel"
            ) {
              const t = edit(current.id),
                record = sheet ? row.id : undefined;
              const title = value.trim() || def.name;
              if (title.length > 500) throw Error("limit");
              if (step.kind === "cancel") {
                t.reminders = t.reminders?.map((m) =>
                  m.title === title && m.row === record && !m.archived
                    ? { ...m, cancelled: true }
                    : m,
                );
              } else {
                (t.reminders ??= []).push({
                  id: key,
                  title,
                  due:
                    Date.parse(now) +
                    (step.kind === "remind" ? (step.delay ?? 60) * 60000 : 0),
                  ...(record ? { row: record } : {}),
                });
              }
            } else if (step.kind === "note") {
              target = key;
              staged.set(key, {
                id: key,
                title: value,
                kind: "note",
                parent: current.parent,
                revision: 0,
                doc: {
                  type: "doc",
                  content: [{ type: "paragraph", attrs: { block_id: key } }],
                },
              });
            } else if (step.kind === "append") {
              target = step.resource!;
              const note = edit(target);
              if (note.kind !== "note") throw Error("destination");
              (note.doc.content ??= []).push({
                type: "paragraph",
                attrs: { block_id: key },
                ...(value ? { content: [{ type: "text", text: value }] } : {}),
              });
            } else {
              if (value.length > 500 || run.changes.length >= 100)
                throw Error("limit");
              target = "webhook";
            }
            if (staged.size > 50) throw Error("limit");
            if (run.changes.length < 100)
              run.changes.push({
                row: row.id,
                step: index + 1,
                target,
                field,
                before: was.slice(0, 500),
                after: value.slice(0, 500),
              });
          }
          run.count++;
        }
      } catch (e) {
        run.error = e instanceof Error ? e.message : "invalid";
        staged.clear();
        run.changes = [];
        run.count = 0;
      }
      if (!run.count && !run.error && !prefix) continue;
      const follow: [Resource, Resource][] = [];
      for (let [id, next] of staged) {
        const old = world.get(id);
        if (old?.kind === "table" && next.kind === "table" && id === current.id)
          next = appendJournals(old, next, "automation", now);
        if (old && id !== current.id) {
          if (!changed.has(id) && id !== source.id) next.revision++;
          if (next.kind === "table" && old.kind === "table")
            next = applyRules(old, next, "automation", now);
          if (def.cascade && chain.length < 4) follow.push([old, next]);
        }
        changed.set(id, next);
        world.set(id, next);
      }
      const root = world.get(current.id)!;
      const logged = {
        ...root,
        workflowRuns: [run, ...(root.workflowRuns ?? [])].slice(0, 100),
      };
      world.set(root.id, logged);
      changed.set(root.id, logged);
      runs.push(run);
      for (const [prev, next] of follow)
        process(prev, world.get(next.id)!, [...chain, flow.id]);
    }
  }
  process(previous, source, []);
  changed.delete(source.id);
  return { item: world.get(source.id)!, related: [...changed.values()], runs };
}
export function simulate(def: Definition, source: Resource, items: Resource[]) {
  const flow = { id: "preview", version: 0, enabled: true, live: def };
  const [root, ...downstream] = plan(
    source,
    { ...source, workflows: [flow] },
    items,
    {
      origin: "preview",
      flow: flow.id,
    },
  ).runs;
  if (!root) throw Error("source");
  return { ...root, downstream };
}

// Daily wall time in the rule's zone. A missing DST hour is skipped; a repeated
// hour is deduplicated by local date in the scheduler.
export function nextDaily(
  hour: number,
  zone: string,
  after: number,
  minute = 0,
  rule?: Pick<Definition, "weekday" | "monthday" | "weekdaysOnly">,
) {
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  });
  // Check the local minute after each offset transition, including half-hour DST.
  for (
    let t = Math.floor(after / 60000) * 60000 + 60000;
    t <= after + 65 * 86400000;
  ) {
    const [h, m] = format.format(new Date(t)).split(":").map(Number);
    if (h === hour && m === minute) {
      if (!rule) return t;
      const d = new Date(clock(new Date(t), zone).today),
        week = d.getUTCDay();
      if (
        (!rule.weekdaysOnly || (week > 0 && week < 6)) &&
        (rule.weekday === undefined || rule.weekday === week) &&
        (rule.monthday === undefined || rule.monthday === d.getUTCDate())
      )
        return t;
    }
    t += ((minute - m + 60) % 60 || 60) * 60000;
  }
  throw Error("zone");
}
export function nextScheduled(
  def: Pick<
    Definition,
    | "interval"
    | "hour"
    | "minute"
    | "zone"
    | "weekday"
    | "monthday"
    | "weekdaysOnly"
  >,
  after: number,
  last?: number,
) {
  if (def.interval) return after + def.interval * 60000;
  const zone = def.zone ?? "UTC";
  const next = (t: number) =>
    nextDaily(def.hour ?? 9, zone, t, def.minute ?? 0, def);
  const due = next(after);
  return last !== undefined &&
    clock(new Date(last), zone).today === clock(new Date(due), zone).today
    ? next(due)
    : due;
}
