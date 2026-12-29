import { useState, useEffect, useRef, useMemo } from "react";
import {
  type Resource,
  type Entry,
  type Change,
  type Annotation,
  preserveAutomation,
  cloneBlock,
  plainText,
} from "@luma/contracts";
import type { LocalRepository } from "@luma/repository";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Star,
  History,
  X,
} from "lucide-react";
import { PageIcon } from "./PageIcon";
import { tr, locale } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ScrollArea } from "./ui/scroll-area";
import { Switch } from "./ui/switch";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { historySummary } from "./table-history";
import { NoteSnapshot, TableSnapshot } from "./VersionPreview";
import {
  useVersionComparison,
  type CompareMode,
} from "./use-version-comparison";
import "./versions.css";

function date(e: Entry) {
  return new Date(e.createdAt).toLocaleDateString(locale);
}
function time(e: Entry) {
  return new Date(e.createdAt).toLocaleTimeString(locale, { hour12: false });
}
function source(e: Entry) {
  return (
    (e.actorId === "owner" ? tr("我") + " · " : "") +
    ({
      import: tr("导入"),
      web: "Web",
      api: "API",
      form: tr("表单"),
      mcp: "MCP",
    }[e.source] ?? e.source)
  );
}
const kinds = { add: "新增", edit: "修改", remove: "移除" } as const;
export default function Versions({ item, ...rest }: Props) {
  return <Browser key={item.id} item={item} {...rest} />;
}
type Props = {
  db: LocalRepository;
  item: Resource;
  save: (r: Resource, c: Change) => void | Promise<boolean | void> | undefined;
  close: () => void;
};
function Browser({ db, item, save, close }: Props) {
  const [log, setLog] = useState<Entry[]>([]),
    [marks, setMarks] = useState(new Map<string, Annotation>()),
    [limit, more] = useState(50),
    [index, setIndex] = useState(-1),
    [error, fail] = useState(""),
    [confirm, ask] = useState(false),
    [busy, wait] = useState(false),
    [all, expand] = useState(false),
    [mode, compare] = useState<CompareMode>("previous"),
    [base, pin] = useState(0),
    [highlight, show] = useState(true),
    [only, filter] = useState(false),
    [cursor, move] = useState(0),
    [drawer, toggle] = useState(false),
    [kind, restrict] = useState<keyof typeof kinds>(),
    [width, resize] = useState(300),
    [selected, choose] = useState<number[]>([]);
  const area = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirm) cancel.current?.focus();
  }, [confirm]);
  useEffect(() => {
    let live = true;
    db.history(item.id)
      .then(({ log, marks }) => {
        if (!live) return;
        setLog(log);
        setMarks(marks);
        setIndex(log.length - 1);
      })
      .catch((e) => {
        if (live) fail(tr(e.message));
      });
    return () => {
      live = false;
    };
  }, [db, item.id]);
  const current = log[index];
  const { groups, snapshot, before, after, changes, visible, shown } =
    useVersionComparison(
      item,
      log,
      marks,
      index,
      all,
      mode,
      base,
      confirm,
      highlight,
    );
  const hits = useMemo(
    () => visible?.hits.filter((h) => !kind || h.kind === kind) ?? [],
    [visible, kind],
  );
  const position = Math.min(cursor, Math.max(0, hits.length - 1)),
    focus = hits[position];
  useEffect(() => {
    if (area.current && !focus?.block) area.current.scrollTop = 0;
  }, [focus, shown]);
  if (
    !snapshot ||
    !shown ||
    !visible ||
    !changes ||
    !current ||
    !before ||
    !after
  )
    return (
      <div className="p-6">
        <Button variant="ghost" onClick={close}>
          <ArrowLeft />
          {tr("返回编辑")}
        </Button>
        <p role="status">{error || tr("正在校验版本…")}</p>
      </div>
    );
  const mark = marks.get(current.id) ?? {
    id: current.id,
    name: "",
    message: "",
    starred: false,
  };
  function update(p: Partial<Annotation>) {
    const next = { ...mark, ...p };
    setMarks(new Map(marks).set(current.id, next));
    db.annotate(next).catch((e) => fail(tr(e.message)));
  }
  const locked = item.kind === "note" && item.pageStyle?.locked;
  const stale = log.at(-1)?.revision !== item.revision;
  const blocks = snapshot.kind === "note" ? (snapshot.doc.content ?? []) : [];
  async function apply(copy = false) {
    if (locked || busy || stale || !snapshot || !current) return;
    const next = {
      ...snapshot,
      parent: item.parent,
      order: item.order,
      favorite: item.favorite,
      favoriteOrder: item.favoriteOrder,
      deleted: item.deleted,
    } as Resource;
    preserveAutomation(item, next);
    const target =
      copy && item.kind === "note"
        ? {
            ...item,
            doc: {
              ...item.doc,
              content: [
                ...(item.doc.content ?? []),
                ...blocks
                  .filter((_, i) => selected.includes(i))
                  .map(cloneBlock),
              ],
            },
          }
        : next;
    wait(true);
    try {
      const ok = await save(target, {
        op: "command",
        label: copy ? tr("提取历史块") : tr("恢复版本"),
        restoredFrom: current.id,
      });
      if (ok === false) fail(tr("保存失败"));
      else close();
    } catch {
      fail(tr("保存失败"));
    } finally {
      wait(false);
    }
  }
  function select(i: number) {
    restrict(undefined);
    setIndex(i);
    move(0);
    choose([]);
    ask(false);
    toggle(false);
  }
  function changeMode(m: CompareMode) {
    restrict(undefined);
    if (m === "custom") pin(index);
    compare(m);
    move(0);
    show(true);
    filter(false);
  }
  function restore(on: boolean) {
    restrict(undefined);
    ask(on);
    move(0);
    show(true);
    filter(false);
    toggle(false);
  }
  const list = groups.slice(
    0,
    Math.max(limit, groups.findIndex((g) => g.end === index) + 1),
  );
  const timeFor = (revision: number) =>
    log.find((e) => e.revision === revision)?.createdAt ?? current.createdAt;
  function stats(interactive = false) {
    return (Object.keys(kinds) as (keyof typeof kinds)[]).map((k) => {
      const count = changes!.hits.filter((h) => h.kind === k).length;
      const text = tr(kinds[k]) + " " + count;
      return interactive ? (
        <Button
          key={k}
          variant="plain"
          data-kind={k}
          aria-pressed={kind === k}
          disabled={!count}
          onClick={() => {
            restrict(kind === k ? undefined : k);
            move(0);
          }}
        >
          {text}
        </Button>
      ) : (
        <span key={k} data-kind={k}>
          {text}
        </span>
      );
    });
  }
  const sourceVersion = "v" + before.revision + " → v" + after.revision;
  return (
    <div
      className="version-browser"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented && (confirm || drawer)) {
          e.preventDefault();
          e.stopPropagation();
          if (confirm) restore(false);
          else toggle(false);
        }
      }}
    >
      <div
        ref={(el) => {
          if (el) el.inert = confirm;
        }}
        className="flex flex-col min-h-0 flex-1"
      >
        <div className="version-bar">
          <Button variant="ghost" size="sm" onClick={close}>
            <ArrowLeft />
            {tr("返回编辑")}
          </Button>
          <strong className="hidden lg:block truncate max-w-[20vw]">
            {shown.title}
          </strong>
          <span
            className="truncate text-xs text-muted-foreground"
            title={date(current) + " " + time(current)}
          >
            {date(current)} {time(current)} · v{snapshot.revision}
          </span>
          <div className="flex-1" />
          <Tabs
            className="version-modes"
            value={mode}
            onValueChange={(m) => changeMode(m as CompareMode)}
          >
            <TabsList aria-label={tr("版本比较")}>
              {(["previous", "current", "custom"] as const).map((m, i) => (
                <TabsTrigger key={m} value={m} disabled={confirm}>
                  {tr(["本次修改", "与当前比较", "自定义比较"][i])}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="flex-1" />
          <label className="version-switch flex items-center gap-2">
            <span className="hidden sm:inline">{tr("显示变更")}</span>
            <Switch
              aria-label={tr("显示变更")}
              checked={highlight}
              onCheckedChange={(v) => {
                show(v);
                filter(false);
                move(0);
                restrict(undefined);
              }}
            />
          </label>
          {!confirm && (
            <Button
              size="sm"
              disabled={locked || stale || index === log.length - 1}
              onClick={() => restore(true)}
            >
              {tr("预览恢复")}
            </Button>
          )}
        </div>
        {error || stale ? (
          <p className="text-destructive px-4" role="alert">
            {error || tr("版本已更新，请重新打开历史")}
          </p>
        ) : null}
        <div className="flex min-h-0 flex-1 relative">
          <section className="version-content flex flex-1 min-w-0 flex-col">
            <div className="version-tools">
              <span className="text-muted-foreground">
                {highlight ? sourceVersion : "v" + snapshot.revision}
              </span>
              {highlight && (
                <>
                  {stats(true)}
                  <div className="flex-1" />
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-pressed={only}
                    disabled={!hits.length}
                    onClick={() => filter(!only)}
                  >
                    {tr("仅看变更")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={hits.length < 2}
                    aria-label={tr("上一处")}
                    onClick={() =>
                      move((position + hits.length - 1) % hits.length)
                    }
                  >
                    <ChevronLeft />
                  </Button>
                  <span className="tabular-nums">
                    {hits.length ? position + 1 : 0} / {hits.length}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={hits.length < 2}
                    aria-label={tr("下一处")}
                    onClick={() => move((position + 1) % hits.length)}
                  >
                    <ChevronRight />
                  </Button>
                </>
              )}
            </div>
            {highlight && (
              <div className="version-hint" role="status">
                {mode === "custom" && !confirm && index === base
                  ? tr("在时间线选择要比较的版本")
                  : focus?.label || tr("无内容变更")}
              </div>
            )}
            {visible.table ? (
              <>
                <TableSnapshot
                  key={shown.revision}
                  table={visible.table}
                  hits={hits}
                  focus={focus}
                  only={only || !!kind}
                />
              </>
            ) : (
              <div ref={area} className="overflow-auto flex-1">
                <article
                  className={
                    "mx-auto px-6 py-8 " +
                    (shown.kind === "note" && shown.pageStyle?.fullWidth
                      ? ""
                      : "max-w-[812px]")
                  }
                >
                  {shown.kind === "note" && shown.pageStyle?.cover && (
                    <div
                      className="page-cover"
                      data-cover={shown.pageStyle.cover}
                    />
                  )}
                  <PageIcon item={shown} size={32} />
                  <h1 className="text-3xl font-bold mb-6 break-words">
                    {shown.title || tr("未命名")}
                  </h1>
                  <NoteSnapshot
                    at={timeFor(shown.revision)}
                    beforeAt={timeFor(before.revision)}
                    parts={
                      kind
                        ? visible.parts.filter((p) => p.kind === kind)
                        : visible.parts
                    }
                    focus={focus}
                    only={only || !!kind}
                  />
                </article>
              </div>
            )}
          </section>
          {drawer && (
            <button
              className="version-shade"
              aria-label={tr("关闭")}
              onClick={() => toggle(false)}
            />
          )}
          <div className="version-rail" data-open={drawer} style={{ width }}>
            <div
              className="version-divider"
              role="separator"
              aria-label={tr("时间线")}
              aria-orientation="vertical"
              aria-valuemin={248}
              aria-valuemax={480}
              aria-valuenow={width}
              tabIndex={0}
              onPointerDown={(e) =>
                e.currentTarget.setPointerCapture(e.pointerId)
              }
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  resize(Math.max(248, Math.min(480, innerWidth - e.clientX)));
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  resize(
                    Math.max(
                      248,
                      Math.min(480, width + (e.key === "ArrowLeft" ? 16 : -16)),
                    ),
                  );
                }
              }}
            />
            <div className="flex items-center gap-1 px-3 py-2 border-b border-border">
              <strong className="flex-1">{tr("版本历史")}</strong>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  expand(!all);
                  move(0);
                  restrict(undefined);
                }}
              >
                {tr(all ? "合并连续编辑" : "查看逐次修改")}
              </Button>
              <Popover>
                <PopoverTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={tr("更多操作")}
                    />
                  }
                >
                  <Ellipsis />
                </PopoverTrigger>
                <PopoverContent align="end" className="grid gap-2 p-3">
                  <div className="flex gap-1">
                    <Input
                      placeholder={tr("版本名称")}
                      value={mark.name}
                      onChange={(e) => update({ name: e.target.value })}
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={tr("收藏版本")}
                      aria-pressed={mark.starred}
                      onClick={() => update({ starred: !mark.starred })}
                    >
                      <Star fill={mark.starred ? "currentColor" : "none"} />
                    </Button>
                  </div>
                  <Input
                    placeholder={tr("版本备注")}
                    value={mark.message}
                    onChange={(e) => update({ message: e.target.value })}
                  />
                  {blocks.length > 0 && (
                    <details>
                      <summary>{tr("所选版本的块")}</summary>
                      <div className="max-h-48 overflow-auto">
                        {blocks.map((b, i) => (
                          <Button
                            key={i}
                            variant="ghost"
                            className="w-full justify-start"
                            aria-pressed={selected.includes(i)}
                            onClick={() =>
                              choose(
                                selected.includes(i)
                                  ? selected.filter((n) => n !== i)
                                  : [...selected, i],
                              )
                            }
                          >
                            <span className="truncate">
                              {selected.includes(i) ? "✓ " : ""}
                              {plainText(b) || b.type}
                            </span>
                          </Button>
                        ))}
                      </div>
                      {!!selected.length && (
                        <Button
                          disabled={locked || busy || stale}
                          onClick={() => apply(true)}
                        >
                          {tr("复制所选块到当前笔记")}
                        </Button>
                      )}
                    </details>
                  )}
                </PopoverContent>
              </Popover>
              <Button
                className="md:hidden"
                size="icon-sm"
                variant="ghost"
                onClick={() => toggle(false)}
                aria-label={tr("关闭")}
              >
                <X />
              </Button>
            </div>
            <ScrollArea rootClassName="flex-1 min-h-0">
              {list.map(({ start, end }, i) => {
                const e = log[end],
                  m = marks.get(e.id);
                return (
                  <div key={e.id}>
                    {(!i || date(log[list[i - 1].end]) !== date(e)) && (
                      <div className="text-xs text-muted-foreground px-4 py-2">
                        {date(e) === new Date().toLocaleDateString(locale)
                          ? tr("今天")
                          : date(e)}
                      </div>
                    )}
                    <Button
                      variant="plain"
                      className="version-row"
                      aria-pressed={index === end}
                      onClick={() => select(end)}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs text-muted-foreground">
                          {time(e)} · {source(e)}{" "}
                          {end === log.length - 1 ? tr("· 当前") : ""}{" "}
                          {mode === "custom" && base === end
                            ? " · v" + e.revision
                            : ""}
                        </span>
                        <span className="block break-words">
                          {m?.starred ? "★ " : ""}
                          {m?.name || historySummary(e.summary, tr)}
                        </span>
                        {m?.message && (
                          <small className="block truncate">{m.message}</small>
                        )}
                      </span>
                      {start !== end && <small>×{end - start + 1}</small>}
                    </Button>
                  </div>
                );
              })}
              {groups.length > list.length && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => more(list.length + 50)}
                >
                  {tr("加载更早的版本")}
                </Button>
              )}
            </ScrollArea>
            <Button
              className="m-3"
              variant="outline"
              size="sm"
              disabled={confirm}
              onClick={() =>
                changeMode(mode === "custom" ? "current" : "custom")
              }
            >
              {tr(mode === "custom" ? "改为与当前内容比较" : "设为比较起点")}
            </Button>
          </div>
        </div>
        <div className="version-mobile">
          <Button
            aria-label={tr("上一版本")}
            size="icon-sm"
            variant="ghost"
            disabled={index === 0}
            onClick={() => {
              expand(true);
              select(index - 1);
            }}
          >
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => toggle(true)}>
            <History />
            {tr("版本历史")} · {time(current)}
          </Button>
          <Button
            aria-label={tr("下一版本")}
            size="icon-sm"
            variant="ghost"
            disabled={index === log.length - 1}
            onClick={() => {
              expand(true);
              select(index + 1);
            }}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      {confirm && (
        <div
          className="version-confirm"
          role="alertdialog"
          aria-modal="true"
          aria-label={tr("恢复版本")}
        >
          <div className="flex-1">
            {(error || stale) && (
              <p role="alert">{error || tr("版本已更新，请重新打开历史")}</p>
            )}
            <strong>
              {tr("恢复版本")} · v{snapshot.revision}
            </strong>
            <div className="flex gap-3 my-3">{stats()}</div>
            <p>
              {tr("将以所选版本替换当前内容并生成新版本，保留后续历史。")}
              {item.kind === "table" ? tr("行详情正文保持不变。") : ""}
            </p>
          </div>
          <Button
            ref={cancel}
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => restore(false)}
          >
            {tr("取消")}
          </Button>
          <Button
            disabled={busy || stale || locked}
            size="sm"
            onClick={() => apply()}
          >
            {tr("确认恢复")}
          </Button>
        </div>
      )}
    </div>
  );
}
