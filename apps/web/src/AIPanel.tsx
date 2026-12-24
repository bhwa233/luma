import { InputGroup, InputGroupTextarea } from "./ui/input-group";
import {
  useAssistantChat,
  requestedEdit,
  readPreview,
} from "./useAssistantChat";
import { Info, Settings2, Copy, RotateCcw, Pencil, AtSign } from "lucide-react";
import { ScrollArea } from "./ui/scroll-area";
import { api } from "./sync";
import { useConsent } from "./AIConsent";
import { lazy, Suspense, useEffect, useContext, useState, useRef } from "react";
import {
  ArrowUp,
  Maximize2,
  Minimize2,
  Plus,
  Sparkles,
  Square,
  X,
  History,
} from "lucide-react";
import { writable } from "@luma/automation";
import { initialFields, type Resource } from "@luma/contracts";
import { Workspace } from "./References";
import { Button } from "./ui/button";
import { Picker } from "./TableControls";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import { tr } from "./i18n";
import { TextDiff } from "./TextDiff";
import {
  policy,
  rounds,
  saveRound,
  settings,
  serviceName,
  problem,
  type Settings,
  toolSummary,
  type Intent,
  type Round,
} from "./ai-client";
import { apply, instruction, propose, source } from "./ai-proposals";
import "./ai.css";
const Message = lazy(() => import("./AIMessage"));
const modes = {
  chat: "问 AI",
  append: "追加到笔记",
  replace: "替换选区",
  title: "生成标题",
  formula: "生成公式",
  fill: "填充列",
  workflow: "生成工作流",
};
export function Difference({
  before,
  after,
}: {
  before: string;
  after: string;
}) {
  const [view, set] = useState(0);
  return (
    <div>
      <div className="flex gap-1 mb-2">
        {["变更", "原文", "新文"].map((label, i) => (
          <Button
            key={label}
            size="xs"
            variant={i === view ? "secondary" : "ghost"}
            onClick={() => set(i)}
          >
            {tr(label)}
          </Button>
        ))}
      </div>
      <div className="whitespace-pre-wrap break-words max-h-64 overflow-auto">
        {view === 1 ? (
          before
        ) : view === 2 ? (
          after
        ) : (
          <TextDiff before={before} after={after} signs />
        )}
      </div>
    </div>
  );
}
export default function AIPanel({
  request,
  current,
  close,
  write,
  configure,
}: {
  request: Intent;
  current: Intent;
  close: () => void;
  write: (r: Resource) => Promise<boolean>;
  configure: () => void;
}) {
  const { confirm, dialog } = useConsent();
  const { items: visible, all } = useContext(Workspace);
  const [files, upload] = useState<{ title: string; text: string }[]>([]),
    [directory, index] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  async function addFile(file?: File) {
    if (!file) return;
    try {
      if (file.size > 8000000) throw Error();
      let text = "";
      if (file.type === "application/pdf") {
        const { readPdf } = await import("./PdfReader");
        text = await readPdf(file);
      } else text = await file.slice(0, 64000).text();
      if (!text.trim()) throw Error();
      upload((list) =>
        [...list, { title: file.name, text: text.slice(0, 16000) }].slice(-3),
      );
    } catch {
      report(tr("预览失败"));
    }
  }
  const { live, run } = useAssistantChat();
  const [draft, set] = useState(request),
    [q, type] = useState(request.prompt ?? ""),
    [extra, attach] = useState<string[]>([]),
    [history, update] = useState<Round[]>([]),
    [thread, select] = useState(() => crypto.randomUUID() as string),
    [busy, wait] = useState(false),
    [msg, report] = useState(""),
    [config, setup] = useState<Settings>(),
    [full, expand] = useState(false),
    [width, size] = useState(400),
    [listing, list] = useState(false);
  const candidateForLive = useRef(false);
  const abort = useRef<AbortController>(),
    end = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null),
    generation = useRef(0);
  const i: Intent = draft.follow
    ? {
        ...current,
        follow: true,
        mode:
          current.readonly ||
          current.id !== draft.id ||
          (draft.view?.id !== current.view?.id && draft.view)
            ? "chat"
            : draft.mode,
        field: draft.field,
      }
    : draft;
  const focused = new Set(i.cells?.flatMap((c) => c.columns));
  const detail = all.find(
    (r) => r.id === i.id && r.kind === "note" && !r.deleted && r.detailOf,
  );
  const owner =
    detail?.detailOf && visible.find((t) => t.id === detail.detailOf?.table);
  const items =
    detail &&
    owner?.kind === "table" &&
    owner.detailMode !== "off" &&
    owner.rows.some((r) => r.id === detail.detailOf?.row)
      ? [...visible, detail]
      : visible;
  const page = items.find((r) => r.id === i.id),
    pages = items.filter((r) => ["note", "table"].includes(r.kind)),
    target =
      page?.kind === "table"
        ? writable(page).filter(
            (f) =>
              f.type !== "button" &&
              (!i.columns || i.columns.includes(f.id)) &&
              (!focused.size || focused.has(f.id)),
          )
        : [];
  if (i.mode === "fill" && !target.some((f) => f.id === i.field)) {
    if (i.follow && target.length) i.field = target[0].id;
    else if (i.follow) i.mode = "chat";
  }
  const messages = history.filter((r) => r.thread === thread);
  useEffect(() => {
    const initial = generation.current;
    void rounds().then((rs) => {
      if (initial !== generation.current) return;
      update(
        rs.map((r) =>
          r.status === "running" ? { ...r, status: "stopped" } : r,
        ),
      );
      if (rs.length) select(rs.at(-1)!.thread);
    });
    function configChanged(e: Event) {
      setup((e as CustomEvent<Settings>).detail);
    }
    window.addEventListener("ai-config", configChanged);
    function refreshPolicy() {
      set((draft) => ({
        ...draft,
        mode: policy() === "read" ? "chat" : draft.mode,
      }));
    }
    window.addEventListener("ai-policy", refreshPolicy);
    window.addEventListener("storage", refreshPolicy);
    function clear() {
      upload([]);
      index(false);
      generation.current++;
      abort.current?.abort();
      update([]);
      select(crypto.randomUUID());
      type("");
      attach([]);
    }
    window.addEventListener("ai-clear", clear);
    return () => {
      generation.current++;
      abort.current?.abort();
      window.removeEventListener("ai-clear", clear);
      window.removeEventListener("ai-config", configChanged);
      window.removeEventListener("ai-policy", refreshPolicy);
      window.removeEventListener("storage", refreshPolicy);
    };
  }, []);
  useEffect(() => {
    abort.current?.abort();
    set(policy() === "read" ? { ...request, mode: "chat" } : request);
    upload([]);
    index(false);
    type(request.prompt ?? "");
    attach([]);
    report("");
    list(false);
    input.current?.focus();
    void settings()
      .then(setup)
      .catch(() => setup(undefined));
  }, [request]);
  useEffect(
    () => void end.current?.scrollIntoView({ block: "nearest" }),
    [messages.length, messages.at(-1)?.answer, live],
  );
  function upsert(r: Round) {
    update((old) =>
      [...old.filter((x) => x.id !== r.id), r].sort((a, b) => a.at - b.at),
    );
  }
  async function record(r: Round) {
    upsert(r);
    await saveRound(r);
  }
  async function accept(r: Round, index?: number) {
    const resource = items.find((p) => p.id === r.intent.id);
    if (
      policy() === "read" ||
      !resource ||
      (resource.kind === "note" && resource.pageStyle?.locked) ||
      resource.revision !== r.revision ||
      !r.proposals
    )
      return report(tr("内容已变更"));
    const pending = r.proposals.filter(
      (p, j) => !p.state && (index === undefined || j === index),
    );
    if (!pending.length) return;
    wait(true);
    try {
      const next = apply(resource, r, pending, items);
      if (!(await write(next))) throw Error();
      await record({
        ...r,
        revision: resource.revision + 1,
        appliedAt: Date.now(),
        tools: [
          ...(r.tools ?? []),
          {
            name: r.intent.mode === "formula" ? "draft_formula" : "应用更改",
            status: "done",
            count: pending.length,
          },
        ],
        proposals: r.proposals.map((p) =>
          pending.includes(p) ? { ...p, state: "applied" } : p,
        ),
      });
    } catch {
      report(tr("内容已变更或无法应用，请重新生成"));
    } finally {
      wait(false);
    }
  }
  const regenerate = useRef(false);
  useEffect(() => {
    if (regenerate.current) {
      regenerate.current = false;
      void send();
    }
  });
  function retry(r: Round, immediate = false) {
    if (
      r.intent.selection &&
      r.intent.selection.revision !==
        items.find((p) => p.id === r.intent.id)?.revision
    )
      return report(tr("内容已变更"));
    regenerate.current = immediate;
    upload([]);
    index(false);
    type(r.question);
    set({
      ...r.intent,
      mode:
        r.intent.mode === "append" ||
        (r.intent.selection &&
          r.revision !== items.find((p) => p.id === r.intent.id)?.revision)
          ? "chat"
          : r.intent.mode,
    });
    attach(r.sources.filter((p) => p.id !== r.intent.id).map((p) => p.id));
    input.current?.focus();
  }
  const sending = useRef(false);
  async function send() {
    if (sending.current) return;
    sending.current = true;
    try {
      await sendOnce();
    } finally {
      sending.current = false;
    }
  }
  async function sendOnce() {
    const token = generation.current;
    if (!q.trim() || busy || !config) return;
    if (!config.services.find((s) => s.id === config.provider)?.available)
      return report(tr("AI 服务不可用"));
    if (i.mode === "fill" && !target.some((f) => f.id === i.field))
      return report(tr("请选择目标字段"));
    if (
      i.mode &&
      i.mode !== "chat" &&
      (!page ||
        policy() === "read" ||
        i.readonly ||
        (page.kind === "note" && page.pageStyle?.locked))
    )
      return report(tr("请先选择可编辑的资源"));
    if (i.selection && i.selection.revision !== page?.revision)
      return report(tr("内容已变更"));
    const sources = [...new Set([i.id, ...extra])]
      .map((id) => pages.find((p) => p.id === id))
      .filter((p): p is Resource => !!p);
    const context = sources.map((p) => source(p, p === page ? i : {}, items));
    const last = messages
      .filter((m) => m.status === "done")
      .slice(-4)
      .map((m) => [m.question.slice(0, 600), m.answer.slice(0, 1200)]);
    const catalog = directory
      ? pages.slice(0, 100).map(({ id, title, kind }) => ({ id, title, kind }))
      : undefined;
    const connections =
      i.mode === "workflow"
        ? await api("ai/connections").catch(() => [])
        : undefined;
    const prompt = JSON.stringify({
      connections,
      history: last,
      sources: context,
      files,
      catalog,
      question: q,
    });
    if (prompt.length > 48000)
      return report(tr("上下文过长，请减少引用或缩小选区"));
    const candidate =
      page?.kind === "note" &&
      !page.pageStyle?.locked &&
      policy() !== "read" &&
      !i.readonly
        ? i.mode === "append"
          ? "append"
          : !extra.length && !files.length && !directory
            ? requestedEdit(q, i)
            : undefined
        : undefined;
    const model = serviceName(config);
    if (
      !(await confirm(
        tr("将问题、最近四轮对话及以下上下文发送至") +
          " " +
          model +
          "?\n" +
          [
            ...sources.map((p) => p.title),
            ...files.map((f) => f.title),
            directory ? tr("工作区目录") : "",
          ]
            .filter(Boolean)
            .join(" · ") +
          "\n" +
          prompt.length +
          " " +
          tr("字符"),
        prompt,
      ))
    )
      return;
    if (token !== generation.current) return;
    const controller = new AbortController();
    candidateForLive.current = !!candidate;
    abort.current = controller;
    wait(true);
    report("");
    type("");
    set({ ...i, mode: "chat", field: undefined, prompt: undefined });
    let r: Round = {
      id: crypto.randomUUID(),
      thread,
      at: Date.now(),
      question: q,
      intent: { ...i, follow: undefined },
      revision: page?.revision,
      answer: "",
      status: "running",
      tools: [
        {
          name: "读取上下文",
          status: "done",
          count: sources.length + files.length + Number(directory),
        },
        { name: "模型请求", status: "running" },
      ],
      model,
      sources: sources.map(({ id, title }) => ({ id, title })),
    };
    try {
      await record(r);
      const raw = await run(
        q,
        {
          config,
          prompt,
          system: instruction(candidate ? { ...i, mode: "chat" } : i),
          proposal: candidate,
        },
        controller.signal,
        (partial) => {
          r = { ...r, answer: partial };
        },
      );
      const { answer, preview: proposed } = candidate
        ? readPreview(raw)
        : { answer: raw, preview: false };
      const preview =
        proposed &&
        !(
          candidate === "title" &&
          (answer.length > 500 || /[\r\n]/.test(answer))
        );
      if (!answer.trim()) throw Error();
      r = {
        ...r,
        answer,
        intent: candidate
          ? { ...r.intent, mode: preview ? candidate : "chat" }
          : r.intent,
      };
      if (token !== generation.current) return;
      controller.signal.throwIfAborted();
      r.tools!.at(-1)!.status = "done";
      if (r.intent.mode && r.intent.mode !== "chat")
        r.tools!.push({
          name: i.mode === "formula" ? "preview_formula" : "校验提案",
          status: "running",
        });
      r = {
        ...r,
        status: "done",
        proposals: page ? propose(page, r.intent, r.answer, items) : undefined,
      };
    } catch (e) {
      r = {
        ...r,
        status: controller.signal.aborted ? "stopped" : "error",
        message: controller.signal.aborted ? tr("已停止") : problem(e),
      };
    } finally {
      wait(false);
    }
    if (token !== generation.current) return;
    r.tools!.at(-1)!.status = r.status;
    if (r.proposals) r.tools!.at(-1)!.count = r.proposals.length;
    r.duration = Date.now() - r.at;
    await record(r);
    if (
      r.proposals &&
      policy() === "auto" &&
      i.mode === "append" &&
      !page?.workflows?.some((f) => f.enabled)
    )
      await accept(r);
  }
  const available = (Object.keys(modes) as (keyof typeof modes)[]).filter(
    (m) =>
      m === "chat" ||
      (page &&
        !i.readonly &&
        !(page.kind === "note" && page.pageStyle?.locked) &&
        policy() !== "read" &&
        (m === "workflow" ||
          m === "title" ||
          (page.kind === "table"
            ? m === "formula" || (m === "fill" && !!target.length)
            : m === "append" || (m === "replace" && i.selection)))),
  );
  const mention = q.match(/@([^@\s]*)$/);
  return (
    <div
      className={"ai-panel" + (full ? " ai-full" : "")}
      style={{ width }}
      aria-label="Luma AI"
    >
      {dialog}
      <div
        className="ai-grip"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            size(
              Math.max(
                340,
                Math.min(innerWidth * 0.65, innerWidth - e.clientX),
              ),
            );
        }}
      />
      <div className="flex items-center gap-1 border-b border-border px-4 h-14 shrink-0">
        <Sparkles size={16} className="text-[var(--blue)]" />
        <strong className="flex-1">Luma AI</strong>
        <Button
          variant="ghost"
          size="icon-sm"
          title={config ? serviceName(config) : tr("配置 AI")}
          aria-label={tr("配置 AI")}
          onClick={configure}
        >
          <Settings2 />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr("新对话")}
          disabled={busy}
          onClick={() => {
            select(crypto.randomUUID());
            upload([]);
            index(false);
            list(false);
            type("");
            attach([]);
            set({
              ...i,
              selection: undefined,
              mode: "chat",
              field: undefined,
              prompt: undefined,
            });
          }}
        >
          <Plus />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr("对话历史")}
          onClick={() => list(!listing)}
        >
          <History />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ai-expand"
          aria-label={tr("全屏")}
          onClick={() => expand(!full)}
        >
          {full ? <Minimize2 /> : <Maximize2 />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr("关闭 AI")}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      <ScrollArea rootClassName="flex-1" className="p-4">
        <div className="mx-auto max-w-3xl grid gap-5">
          {listing ? (
            [
              ...new Map(
                [...history].reverse().map((r) => [r.thread, r]),
              ).values(),
            ].map((r) => (
              <Button
                key={r.thread}
                variant="ghost"
                className="justify-start truncate"
                onClick={() => {
                  select(r.thread);
                  type("");
                  upload([]);
                  index(false);
                  attach([]);
                  set(
                    request.follow
                      ? { ...current, follow: true }
                      : { id: r.intent.id },
                  );
                  list(false);
                }}
              >
                {r.question.slice(0, 30)}
              </Button>
            ))
          ) : (
            <>
              {!messages.length && (
                <div className="mt-10 grid justify-items-start gap-2">
                  <Sparkles className="text-[var(--blue)]" />
                  <h2 className="font-semibold text-lg">
                    {tr("有什么可以帮你？")}
                  </h2>
                  {(i.selection
                    ? ["润色", "翻译为英文", "总结", "改写", "生成清单"]
                    : [
                        "总结当前内容",
                        "提取待办清单",
                        ...(available.includes("workflow")
                          ? ["生成工作流"]
                          : []),
                      ]
                  ).map((p, j) => (
                    <Button
                      key={p}
                      variant="outline"
                      onClick={() => {
                        type(tr(p));
                        set({
                          ...i,
                          mode:
                            policy() === "read" ||
                            i.readonly ||
                            (page?.kind === "note" && page.pageStyle?.locked)
                              ? "chat"
                              : i.selection
                                ? "replace"
                                : j === 2
                                  ? "workflow"
                                  : "chat",
                        });
                        input.current?.focus();
                      }}
                    >
                      {tr(p)}
                    </Button>
                  ))}
                </div>
              )}
              {messages.map((r) => {
                const running = r.status === "running";
                const pending =
                  r.proposals?.filter((p) => !p.state).length ?? 0;
                const conflict =
                  pending > 0 &&
                  items.find((p) => p.id === r.intent.id)?.revision !==
                    r.revision;
                return (
                  <div key={r.id} className="grid min-w-0 gap-2">
                    <div className="justify-self-end max-w-[90%] whitespace-pre-wrap bg-muted rounded-xl px-3 py-2">
                      {r.question}
                    </div>
                    {!r.proposals && (
                      <Suspense fallback={<div>{r.answer}</div>}>
                        <Message
                          text={
                            running
                              ? candidateForLive.current
                                ? "…"
                                : live
                              : r.answer
                          }
                          running={r.status === "running"}
                        />
                      </Suspense>
                    )}
                    {r.message && <span role="alert">{r.message}</span>}
                    {r.proposals?.map((p, j) => (
                      <div
                        className="grid min-w-0 gap-2 bg-muted/60 p-3 rounded-xl"
                        key={j}
                      >
                        <b>
                          {p.label} ·{" "}
                          {r.sources.find((s) => s.id === r.intent.id)?.title}
                        </b>
                        <div className="max-h-52 overflow-auto">
                          <Suspense fallback={<span>{p.after}</span>}>
                            <Message text={p.after} running={false} />
                          </Suspense>
                        </div>
                        {p.before && (
                          <details>
                            <summary className="text-xs cursor-pointer text-muted-foreground">
                              {tr("查看变更")}
                            </summary>
                            <Difference {...p} />
                          </details>
                        )}
                        {p.state ? (
                          tr(p.state === "applied" ? "已应用" : "已拒绝")
                        ) : (
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              disabled={busy || conflict || policy() === "read"}
                              onClick={() => accept(r, j)}
                            >
                              {tr(
                                r.intent.mode === "append"
                                  ? "确认添加"
                                  : "应用",
                              )}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                record({
                                  ...r,
                                  proposals: r.proposals!.map((x) =>
                                    x === p ? { ...x, state: "rejected" } : x,
                                  ),
                                })
                              }
                            >
                              {tr(r.intent.mode === "append" ? "取消" : "拒绝")}
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                    {conflict && <span role="alert">{tr("内容已变更")}</span>}
                    {pending > 1 && (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          record({
                            ...r,
                            proposals: r.proposals!.map((p) =>
                              p.state ? p : { ...p, state: "rejected" },
                            ),
                          })
                        }
                      >
                        {tr("全部拒绝")}
                      </Button>
                    )}
                    {pending > 1 && (
                      <Button
                        disabled={busy || conflict || policy() === "read"}
                        onClick={() => accept(r)}
                      >
                        {tr("全部应用")}
                      </Button>
                    )}
                    <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
                      {!running && (
                        <>
                          {r.answer && (
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              aria-label={tr("复制回答")}
                              title={tr("复制回答")}
                              onClick={() =>
                                navigator.clipboard
                                  .writeText(r.answer)
                                  .then(() => report(tr("已复制")))
                                  .catch(() => report(tr("复制失败")))
                              }
                            >
                              <Copy />
                            </Button>
                          )}
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            disabled={busy}
                            aria-label={tr(
                              r.status === "done" ? "重新生成" : "重试",
                            )}
                            title={tr("重新生成")}
                            onClick={() => retry(r, true)}
                          >
                            <RotateCcw />
                          </Button>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            disabled={busy}
                            aria-label={tr("编辑重发")}
                            title={tr("编辑重发")}
                            onClick={() => retry(r)}
                          >
                            <Pencil />
                          </Button>
                        </>
                      )}
                      <details className="text-xs text-muted-foreground open:w-full">
                        <summary
                          title={tr("处理过程")}
                          aria-label={tr("处理过程")}
                          className="cursor-pointer list-none inline-flex items-center gap-1 p-1"
                        >
                          <Info size={14} />
                          {running && tr("运行中")}
                        </summary>
                        <div className="flex flex-wrap gap-2">
                          {r.sources.map((p) => (
                            <a
                              className="text-xs underline"
                              href={"#memo=" + p.id}
                              key={p.id}
                            >
                              {p.title}
                            </a>
                          ))}
                        </div>
                        <div>
                          {tr("处理过程")} · {r.duration} ms
                        </div>
                        <div className="border-l pl-3 my-2 space-y-1">
                          <div>{r.model}</div>
                          {toolSummary(r).map((line, j) => (
                            <div key={j}>{line}</div>
                          ))}
                        </div>
                      </details>
                    </div>
                  </div>
                );
              })}
              <div ref={end} />
            </>
          )}
        </div>
      </ScrollArea>
      <div className="ai-composer p-3 w-full max-w-3xl mx-auto">
        <div className="rounded-xl border border-border p-2 shadow-sm focus-within:border-ring">
          {i.mode && i.mode !== "chat" && (
            <div className="flex items-center gap-1">
              <Button
                size="xs"
                variant="secondary"
                onClick={() => set({ ...i, mode: "chat" })}
              >
                {tr(modes[i.mode])} ×
              </Button>
              {i.mode === "fill" && (
                <Picker
                  label={tr("目标字段")}
                  options={target.map((f) => ({ value: f.id, label: f.title }))}
                  value={i.field ?? ""}
                  change={(field) => set({ ...i, field })}
                />
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-1">
            {page && (
              <Button
                size="xs"
                className="max-w-full"
                variant="secondary"
                onClick={() => set({})}
              >
                <span className="truncate">
                  {i.selection ? tr("选区") : page.title.slice(0, 20)}
                  {i.view && " · " + i.view.title}
                </span>{" "}
                ×
              </Button>
            )}
            {page?.kind === "table" && !!i.cells?.length && (
              <span className="max-w-full truncate text-xs bg-muted rounded-md px-2 py-1">
                {tr("选区")} ·{" "}
                {i.cells.reduce((n, r) => n + r.columns.length, 0)} ·{" "}
                {[...focused]
                  .map(
                    (id) =>
                      (page.fields ?? initialFields).find((f) => f.id === id)
                        ?.title,
                  )
                  .join(" / ")}
              </span>
            )}
            {extra.map((id) => (
              <Button
                size="xs"
                variant="secondary"
                key={id}
                onClick={() => attach(extra.filter((x) => x !== id))}
              >
                {pages.find((p) => p.id === id)?.title.slice(0, 20)} ×
              </Button>
            ))}
            {directory && (
              <Button
                size="xs"
                variant="secondary"
                onClick={() => index(false)}
              >
                {tr("工作区目录")} ×
              </Button>
            )}
            {files.map((f, j) => (
              <Button
                size="xs"
                key={j}
                variant="secondary"
                onClick={() => upload(files.filter((v) => v !== f))}
              >
                {f.title.slice(0, 20)} ×
              </Button>
            ))}
            <input
              type="file"
              ref={picker}
              hidden
              accept=".md,.txt,.csv,.json,.pdf"
              onChange={(e) => {
                void addFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          {mention &&
            pages
              .filter(
                (p) =>
                  p.id !== i.id &&
                  !extra.includes(p.id) &&
                  p.title
                    .toLocaleLowerCase()
                    .includes(mention[1].toLocaleLowerCase()),
              )
              .slice(0, 5)
              .map((p) => (
                <Button
                  key={p.id}
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    attach([...new Set([...extra, p.id])]);
                    type(q.slice(0, mention.index));
                  }}
                >
                  {p.title}
                </Button>
              ))}
          {page?.kind === "table" &&
            (i.view?.total ?? i.rows?.length ?? page.rows.length) > 50 && (
              <small>
                {tr(
                  i.cells?.length
                    ? "最多引用 50 行，优先选区"
                    : "仅前 50 条记录",
                )}
              </small>
            )}
          {config &&
            !config.services.find((s) => s.id === config.provider)
              ?.available && (
              <div className="text-xs text-muted-foreground">
                {tr("服务未配置，请检查 Worker 绑定或添加服务")}
              </div>
            )}
          {msg && <div role="alert">{msg}</div>}

          <InputGroup className="border-0 bg-transparent dark:bg-transparent items-end gap-0 shadow-none focus-within:ring-0">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    aria-label={tr("更多操作")}
                    size="icon-sm"
                    variant="ghost"
                  />
                }
              >
                <Plus />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onClick={() => picker.current?.click()}>
                  {tr("选择附件")}
                </DropdownMenuItem>
                {available
                  .filter((m) => m !== "chat")
                  .map((m) => (
                    <DropdownMenuItem
                      key={m}
                      onClick={() => {
                        set({ ...i, mode: m, field: i.field ?? target[0]?.id });
                        requestAnimationFrame(() => input.current?.focus());
                      }}
                    >
                      {tr(modes[m])}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    aria-label={tr("引用内容")}
                    size="icon-sm"
                    variant="ghost"
                  />
                }
              >
                <AtSign />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="max-h-60 overflow-auto">
                <DropdownMenuItem onClick={() => picker.current?.click()}>
                  {tr("选择附件")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => index(true)}>
                  {tr("工作区目录")}
                </DropdownMenuItem>
                {pages.slice(0, 100).map((p) => (
                  <DropdownMenuItem
                    key={p.id}
                    onClick={() => attach([...new Set([...extra, p.id])])}
                  >
                    {p.title}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <InputGroupTextarea
              ref={input}
              aria-label={tr("问 AI")}
              placeholder={tr("问 AI，输入 @ 引用内容")}
              rows={1}
              maxLength={8000}
              value={q}
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            {busy ? (
              <Button
                size="icon-sm"
                aria-label={tr("停止")}
                onClick={() => abort.current?.abort()}
              >
                <Square />
              </Button>
            ) : (
              <Button
                size="icon-sm"
                disabled={!q.trim() || !config}
                aria-label={tr("发送给 AI")}
                onClick={send}
              >
                <ArrowUp />
              </Button>
            )}
          </InputGroup>
        </div>
      </div>
    </div>
  );
}
