import { ScrollArea } from "./ui/scroll-area";
import {
  preserveAutomation,
  cloneBlock,
  documentReferences,
  plainText,
} from "@luma/contracts";
import { tr, locale } from "./i18n";

import { historySummary, tableHistory } from "./table-history";
import { useEffect, useMemo, useState } from "react";
import { TextDiff } from "./TextDiff";
import { Star } from "lucide-react";
import {
  type Annotation,
  type Resource,
  type Change,
  type Entry,
  replay,
  timeline,
  digest,
} from "@luma/contracts";
import type { LocalRepository } from "@luma/repository";
import { Input } from "./ui/input";
import { Button } from "./ui/button";

function compare(a: Resource, b: Resource, current: Resource) {
  const rows: string[] = [];
  function add(label: string, x: string, y: string) {
    if (x !== y) rows.push(label + " · " + (x || "—") + " → " + (y || "—"));
  }
  add(tr("标题"), a.title, b.title);
  if (a.kind === "note" && b.kind === "note") {
    const current = documentReferences(a.doc),
      target = documentReferences(b.doc);
    for (const [id, name] of current)
      if (!target.has(id)) rows.push(tr("移除引用 · ") + name);
    for (const [id, name] of target)
      if (!current.has(id)) rows.push(tr("添加引用 · ") + name);
  }
  if (a.kind === "table" && b.kind === "table") {
    add(
      tr("记录模板"),
      a.recordTemplates?.map((t) => t.title).join(" · ") ?? "",
      b.recordTemplates?.map((t) => t.title).join(" · ") ?? "",
    );
    return [
      ...tableHistory(a, b, tr, current.kind === "table" ? current : a),
      ...rows,
    ];
  }
  return rows;
}
export default function Versions({
  db,
  item,
  save,
  close,
}: {
  db: LocalRepository;
  item: Resource;
  save: (r: Resource, c: Change) => void;
  close: () => void;
}) {
  const [log, setLog] = useState<Entry[]>([]),
    [marks, setMarks] = useState(new Map<string, Annotation>()),
    [base, pin] = useState<number>(),
    [limit, more] = useState(50),
    [index, set] = useState(-1),
    [error, fail] = useState(""),
    [confirm, ask] = useState(false),
    [selected, choose] = useState<number[]>([]),
    [all, expand] = useState(false);
  useEffect(() => {
    db.history(item.id)
      .then(({ log, marks }) => {
        setLog(log);
        setMarks(marks);
        set(log.length - 1);
      })
      .catch((e) => fail(tr(e.message)));
  }, [item.id]);
  const current = log[index];
  function safeReplay(at: number) {
    try {
      return replay(log, at);
    } catch {
      return null;
    }
  }
  const preview = useMemo(
    () => (current ? safeReplay(index) : null),
    [log, index],
  );
  const origin = useMemo(
    () =>
      base === undefined || confirm || !log[base] ? item : safeReplay(base),
    [base, log, confirm, item],
  );
  const lines = useMemo(
    () => (origin && preview ? compare(origin, preview, item) : []),
    [origin, preview, item],
  );
  if (error || !origin || (current && !preview))
    return (
      <p role="alert">
        {error || tr("无法读取历史版本")}
        {tr("，历史记录只读。")}
      </p>
    );
  if (!preview || !current) return <p>{tr("正在校验版本…")}</p>;
  const versions = all
    ? log.map((_, end) => ({ end })).reverse()
    : timeline(log, marks);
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
  const before = origin.kind === "note" ? (origin.doc.content ?? []) : [];
  const after = preview.kind === "note" ? (preview.doc.content ?? []) : [];

  const locked = item.kind === "note" && item.pageStyle?.locked;
  function apply(copy = false) {
    if (locked) return;
    let next = {
      ...preview,
      parent: item.parent,
      order: item.order,
      favorite: item.favorite,
      deleted: item.deleted,
    } as Resource;
    preserveAutomation(item, next);
    if (copy && item.kind === "note")
      next = {
        ...item,
        doc: {
          ...item.doc,
          content: [
            ...(item.doc.content ?? []),
            ...after.filter((_, i) => selected.includes(i)).map(cloneBlock),
          ],
        },
      };
    save(next, {
      op: "command",
      label: copy ? tr("提取历史块") : tr("恢复版本"),
      restoredFrom: current.id,
    });
    close();
  }
  return (
    <div className="grid h-[68vh] gap-4 grid-rows-[1fr_40%] sm:grid-cols-[1fr_246px] sm:grid-rows-1">
      <ScrollArea rootClassName="min-w-0" className="p-2">
        <p className="text-xs text-muted-foreground">
          {origin === item
            ? tr("当前内容 → 所选版本 ·")
            : "v" + origin.revision + " → v" + preview.revision + " · "}
          <span className="text-red-500">{tr("移除")}</span> /{" "}
          <span className="text-green-600">{tr("添加")}</span>
        </p>
        <h2 className="text-xl font-semibold py-3">
          {preview.title || tr("未命名")}
        </h2>
        {item.kind === "table" &&
          index === log.length - 1 &&
          origin === item && (
            <p className="py-1 text-muted-foreground">
              {tr("选择较早的版本查看差异")}
            </p>
          )}
        {lines.map((line, i) => (
          <p key={i} className="py-1 break-words [overflow-wrap:anywhere]">
            {line}
          </p>
        ))}
        {item.kind === "note" && (
          <>
            <div className="whitespace-pre-wrap break-words leading-7">
              <TextDiff
                before={before.map(plainText).join("\n")}
                after={after.map(plainText).join("\n")}
              />
            </div>
            <div className="mt-5 border-t border-border pt-3">
              {tr("所选版本的块")}
            </div>
            {after.map((b, i) => {
              const old = before.find(
                (x) => x.attrs?.block_id === b.attrs?.block_id,
              );
              return (
                <Button
                  key={i}
                  variant="ghost"
                  className="flex w-full justify-start truncate"
                  aria-pressed={selected.includes(i)}
                  onClick={() =>
                    choose(
                      selected.includes(i)
                        ? selected.filter((x) => x !== i)
                        : [...selected, i],
                    )
                  }
                >
                  {selected.includes(i) ? "✓ " : ""}
                  {!old
                    ? tr("新增")
                    : digest(old) !== digest(b)
                      ? tr("修改")
                      : before.indexOf(old) !== i
                        ? tr("移动")
                        : "·"}{" "}
                  · {plainText(b) || b.type}
                </Button>
              );
            })}
            {selected.length > 0 && (
              <Button disabled={locked} onClick={() => apply(true)}>
                {tr("复制所选块到当前笔记")}
              </Button>
            )}
          </>
        )}
      </ScrollArea>
      <div className="flex flex-col gap-2 min-h-0 border-l border-border pl-3">
        <Button variant="ghost" size="sm" onClick={() => expand(!all)}>
          {all ? tr("合并连续编辑") : tr("查看逐次修改")}
        </Button>
        <Button
          variant="outline"
          size="xs"
          disabled={confirm}
          onClick={() => pin(base === undefined ? index : undefined)}
        >
          {base === undefined ? tr("设为比较起点") : tr("改为与当前内容比较")}
        </Button>
        <ScrollArea rootClassName="flex-1 min-h-16" horizontal className="">
          {versions.slice(0, limit).map(({ end }) => {
            const e = log[end],
              m = marks.get(e.id);
            return (
              <Button
                variant="ghost"
                className="h-auto w-full flex-col items-start py-2 aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--blue)]"
                aria-pressed={index === end}
                key={e.id}
                onClick={() => {
                  set(end);
                  ask(false);
                  choose([]);
                }}
              >
                <span>
                  {m?.starred ? "★ " : ""}
                  {m?.name || historySummary(e.summary, tr)}{" "}
                  {end === log.length - 1 ? tr("· 当前") : ""}
                </span>
                <small className="text-muted-foreground">
                  {new Date(e.createdAt).toLocaleString(locale)} ·{" "}
                  {e.source === "import"
                    ? tr("导入")
                    : e.source === "web"
                      ? "Web"
                      : e.source === "api"
                        ? "API"
                        : e.source === "form"
                          ? tr("表单")
                          : "MCP"}
                </small>
              </Button>
            );
          })}
          {versions.length > limit && (
            <Button size="sm" variant="ghost" onClick={() => more(limit + 50)}>
              {tr("加载更早的版本")}
            </Button>
          )}
        </ScrollArea>
        <div className="flex gap-1">
          <Input
            placeholder={tr("版本名称")}
            value={mark.name}
            onChange={(e) => update({ name: e.target.value })}
          />
          <Button
            size="icon"
            variant="ghost"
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
        {confirm && (
          <p>
            {tr("将以左侧预览替换当前内容并生成新版本，保留后续历史。")}
            {item.kind === "table" ? tr("行详情正文保持不变。") : ""}
          </p>
        )}
        <Button
          disabled={locked || index === log.length - 1}
          onClick={() => (confirm ? apply() : ask(true))}
        >
          {confirm ? tr("确认恢复") : tr("预览恢复")}
        </Button>
      </div>
    </div>
  );
}
