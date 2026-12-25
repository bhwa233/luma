import { initialFields, classifyCommand, type Resource } from "@luma/contracts";
import { online } from "./spaces";
import { policy, type Intent } from "./ai-client";
import { conversation } from "./agent-tasks";
import { embeds, embeddedIntent } from "./ai-workspace";
import { source } from "./ai-proposals";
import type { TurnInput } from "./agent-runtime";

export function turnContext({
  i,
  extra,
  pages,
  items,
  page,
  messages,
  q,
  mode,
  directory,
  files,
}: Pick<
  TurnInput,
  | "i"
  | "extra"
  | "pages"
  | "items"
  | "page"
  | "messages"
  | "q"
  | "mode"
  | "directory"
  | "files"
>) {
  const sources = [...new Set([i.id, ...extra])]
    .map((id) => pages.find((p) => p.id === id))
    .filter((p): p is Resource => !!p);
  const chat = !i.mode || i.mode === "chat";
  // Resolve the source before choosing extraction or embedded-table promotion.
  const targetPage =
    page ??
    (!i.id && sources.length === 1 && sources[0].kind === "note"
      ? sources[0]
      : undefined);
  const linked = chat && !i.selection ? embeds(items, sources) : [];
  const scopes = new Map<string, Intent>([
    ...sources.map((p) => [p.id, p === page ? i : {}] as const),
    ...linked.map((p) => [p.id, embeddedIntent(p, sources, items)] as const),
  ]);
  sources.push(...linked);
  const context = sources.map((p) => {
    const scope = scopes.get(p.id)!;
    return source(
      p,
      linked.includes(p) ? { ...scope, rows: scope.rows?.slice(0, 8) } : scope,
      items,
    );
  });
  const last = conversation(messages.filter((m) => m.intent.id === page?.id));
  const command = classifyCommand(q, !!i.selection);
  const convert =
    chat && command.table && !(command.note && targetPage?.kind === "table");
  const action =
    targetPage?.kind === "note"
      ? command.tasks
        ? "tasks"
        : command.format
          ? "format"
          : undefined
      : targetPage?.kind === "table" && command.note
        ? "note"
        : undefined;
  const explicit =
    convert && targetPage?.kind === "note"
      ? "table"
      : chat && !extra.length && !files.length && page
        ? action
        : undefined;
  const localTables =
    convert && targetPage?.kind === "note" ? embeds(items, [targetPage]) : [];
  const access = policy() === "read" || i.readonly ? "Ask" : mode;
  const fullPage =
    !i.selection &&
    !i.cells?.length &&
    (page?.kind !== "table" ||
      !i.view ||
      (i.view.total === page.rows.length &&
        (!i.columns ||
          i.columns.length === (page.fields ?? initialFields).length)));
  const agent = {
    mode: access,
    cloud: online && fullPage && !i.readonly && !linked.length,
    notes: sources.some((s) => s.kind === "note") || directory,
    tables: sources.some((s) => s.kind === "table") || directory,
  } as const;
  const catalog = directory
    ? pages.slice(0, 100).map(({ id, title, kind }) => ({ id, title, kind }))
    : undefined;
  return {
    sources,
    chat,
    targetPage,
    linked,
    scopes,
    context,
    last,
    command,
    explicit,
    convert,
    localTables,
    access,
    fullPage,
    agent,
    catalog,
  } as const;
}
