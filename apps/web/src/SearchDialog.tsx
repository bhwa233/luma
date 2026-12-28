import {PageIcon} from "./PageIcon";
import { FieldSelect } from "./BoardSelect";
import { ScrollArea } from "./ui/scroll-area";
import { type SearchArea, type SearchPart } from "@luma/contracts";
import { prefix } from "./spaces";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
const areas = {
  all: "全部内容",
  title: "标题",
  body: "笔记正文",
  cell: "单元格",
  detail: "记录正文",
  attachment: "附件名",
};
type Saved = {
  text: string;
  area: SearchArea;
  within: string;
  filter: keyof typeof types;
  sort: keyof typeof sorts;
};
const storage = prefix + "saved-searches";
function savedSearches(): Saved[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(storage) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter(
          (s) =>
            s &&
            typeof s.text === "string" &&
            typeof s.within === "string" &&
            Object.hasOwn(areas, s.area) &&
            Object.hasOwn(types, s.filter) &&
            Object.hasOwn(sorts, s.sort),
        )
      : [];
  } catch {
    return [];
  }
}
import { askAI } from "./ai-client";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Search,
  PanelRight,
  SlidersHorizontal,
  ChevronDown,
  Check,
  Link2,
  ArrowUpRight,
  X,
  FileText,
  Table2,
  Folder,
  Star,
  SearchX,
  ArrowLeft,
} from "lucide-react";
import type { Resource, Block } from "@luma/contracts";
import type { LocalRepository } from "@luma/repository";
import { fullText, normalize, matchRanges } from "./search";
import { tr, locale } from "./i18n";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import "./search.css";

const dateFormat = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const icons = {
  note: FileText,
  table: Table2,
  folder: Folder,
  shortcut: ArrowUpRight,
};
const types = {
  all: "全部类型",
  note: "笔记",
  table: "表格",
  folder: "文件夹",
  shortcut: "快捷方式",
  favorite: "仅收藏",
};
const sorts = { match: "最佳匹配", time: "最近编辑", name: "按标题" };
function highlight(text: string, q: string) {
  if (!q) return text;

  const pieces: ReactNode[] = [];
  let pos = 0;
  for (const [i, end] of matchRanges(text, q)) {
    pieces.push(text.slice(pos, i), <mark key={i}>{text.slice(i, end)}</mark>);
    pos = end;
  }
  return pieces.length ? [...pieces, text.slice(pos)] : text;
}

// Render only inert document content. No editor commands or embedded controls.
function block(node: Block, q: string): ReactNode {
  const body = node.content?.map((n, i) => (
    <Fragment key={i}>{block(n, q)}</Fragment>
  ));
  switch (node.type) {
    case "text": {
      let value: ReactNode = highlight(node.text ?? "", q);
      for (const mark of node.marks ?? []) {
        if (mark.type === "bold") value = <strong>{value}</strong>;
        if (mark.type === "italic") value = <em>{value}</em>;
        if (mark.type === "strike") value = <s>{value}</s>;
        if (mark.type === "code") value = <code>{value}</code>;
        if (mark.type === "underline" || mark.type === "link")
          value = <u>{value}</u>;
      }
      return value;
    }
    case "heading":
      return <h3 data-level={node.attrs?.level}>{body}</h3>;
    case "hardBreak":
      return <br />;
    case "horizontalRule":
      return <hr />;
    case "paragraph":
      return <p>{body}</p>;
    case "blockquote":
    case "callout":
      return <blockquote>{body}</blockquote>;
    case "taskList":
    case "bulletList":
      return <ul>{body}</ul>;
    case "orderedList":
      return <ol>{body}</ol>;
    case "listItem":
      return <li>{body}</li>;
    case "taskItem":
      return (
        <li className="task">
          {node.attrs?.checked ? "☑ " : "☐ "}
          {body}
        </li>
      );
    case "codeBlock":
      return <pre>{body}</pre>;
    case "table":
      return (
        <div className="search-grid">
          <table>
            <tbody>{body}</tbody>
          </table>
        </div>
      );
    case "tableRow":
      return <tr>{body}</tr>;
    case "tableHeader":
      return <th>{body}</th>;
    case "tableCell":
      return <td>{body}</td>;
    case "resourceEmbed":
      return <p>↗ {highlight(String(node.attrs?.title ?? ""), q)}</p>;
    case "detailsSummary":
      return <strong>{body}</strong>;
    default:
      return body;
  }
}

function menu<T extends string>(
  label: string,
  options: Record<T, string>,
  value: T,
  set: (v: T) => void,
  filter = false,
) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size={filter ? "icon" : "sm"}
            variant="ghost"
            aria-label={tr(label)}
            className={filter && value !== "all" ? "is-on" : ""}
          />
        }
      >
        {filter ? (
          <SlidersHorizontal />
        ) : (
          <>
            {tr(options[value])}
            <ChevronDown />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {(Object.keys(options) as T[]).map((key) => (
          <DropdownMenuItem key={key} onClick={() => set(key)}>
            {tr(options[key])}
            {value === key && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
type Props = {
  details: Resource[];
  catalog?: Resource;
  activeId?: string;
  items: Resource[];
  db: LocalRepository;
  open: (r: Resource) => void;
  name: (r: Resource) => string;
  path: (r: Resource) => Resource[];
  close: () => void;
};
export function SearchDialog({
  activeId,
  catalog,
  details,
  items,
  db,
  open,
  name,
  path,
  close,
}: Props) {
  const [asking, ask] = useState(false);
  const [text, setText] = useState(""),
    q = normalize(text.trim());
  const [sort, order] = useState<keyof typeof sorts>("match"),
    [filter, limit] = useState<keyof typeof types>("all");
  const [selected, select] = useState(0),
    [preview, toggle] = useState(true),
    [mobile, inspect] = useState(false);
  const [feedback, report] = useState("");
  const [times, date] = useState(new Map<string, number>());
  const input = useRef<HTMLInputElement>(null),
    results = useRef<HTMLDivElement>(null),
    article = useRef<HTMLDivElement>(null);
  const index = useMemo(
    () => fullText(items, details, catalog),
    [items, details, catalog],
  );
  const [area, setArea] = useState<SearchArea>("all"),
    [within, setWithin] = useState(""),
    [saved, save] = useState(savedSearches),
    [options, showOptions] = useState(false);
  function persist(next: Saved[]) {
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      save(next);
    } catch {
      report(tr("保存失败"));
    }
  }
  const scopeName = (id: string) =>
    id ? (items.find((r) => r.id === id)?.title ?? tr("已删除")) : tr("工作区");
  const settings = { area, within, text, sort, filter };
  function apply(settings: Saved) {
    setArea(settings.area);
    setWithin(
      items.some((r) => r.id === settings.within) ? settings.within : "",
    );
    limit(settings.filter);
    order(settings.sort);
    setText(settings.text);
    reset();
    showOptions(false);
  }
  useEffect(() => {
    let live = true;
    db.editTimes(items)
      .then((t) => {
        if (live) date(t);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [db, items]);
  const hits = useMemo(() => {
    const found = index
      .find(q, area)
      .filter((r) => !within || path(r).some((p) => p.id === within))
      .filter(
        (r) =>
          filter === "all" ||
          r.kind === filter ||
          (filter === "favorite" && r.favorite),
      );
    if (sort === "match" && !q) {
      const rank = (r: Resource) =>
        r.id === activeId ? 0 : r.kind === "note" || r.kind === "table" ? 1 : 2;
      found.sort((a, b) => rank(a) - rank(b));
    }
    if (sort === "name")
      found.sort((a, b) => name(a).localeCompare(name(b), locale));
    if (sort === "time")
      found.sort((a, b) => (times.get(b.id) ?? 0) - (times.get(a.id) ?? 0));
    return found;
  }, [index, q, filter, sort, times, name, activeId, area, within, path]);
  const current = Math.min(selected, hits.length - 1),
    item = hits[current];
  const target =
    item?.kind === "shortcut" ? items.find((r) => r.id === item.target) : item;
  const page =
    target && (target.kind === "note" || target.kind === "table")
      ? target
      : undefined;
  const trail = (r: Resource) =>
    path(r).slice(0, -1).map(name).join(" / ") || tr("工作区");
  const link = page
    ? location.origin + location.pathname + location.search + "#" + page.id
    : "";
  const narrow = () => matchMedia("(max-width: 720px)").matches;
  function reset() {
    select(0);
    inspect(false);
    if (results.current) results.current.scrollTop = 0;
  }
  function flip() {
    if (narrow()) {
      inspect(!mobile);
      toggle(true);
    } else toggle(!preview);
  }
  function visit(tab = false) {
    if (!item) return;
    if (tab && link) window.open(link, "_blank", "noopener,noreferrer");
    else go(item);
  }
  useLayoutEffect(() => {
    results.current
      ?.querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [current, sort, filter, q]);
  useLayoutEffect(() => {
    report("");
    const el = article.current;
    if (!el) return;
    el.scrollTop = 0;
    const mark = el.querySelector("button,mark");
    if (mark && (!narrow() || mobile))
      mark.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [item?.id, q, preview, mobile, area]);
  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => report(""), 1800);
    return () => clearTimeout(t);
  }, [feedback]);

  const rows = target && index.tables.get(target.id);
  const [shown, showMore] = useState(50);
  useEffect(() => showMore(50), [item?.id, q, area]);
  const locations =
    item && q
      ? index.matches(item, q, area).filter((p) => p.recordId || p.blockId)
      : [];
  function jump(r: Resource, hit?: SearchPart) {
    if (hit?.recordId)
      sessionStorage.setItem(prefix + "reminder-row:" + r.id, hit.recordId);
    open(r);
    if (hit?.recordId) window.dispatchEvent(new Event("luma-record"));
    else if (hit?.blockId) location.hash = r.id + "/block/" + hit.blockId;
  }
  function go(r: Resource) {
    const hit = q ? index.matches(r, q, area)[0] : undefined;
    jump(r, hit?.area === "cell" ? undefined : hit);
  }
  const documentPreview = useMemo(
    () => (preview && target?.kind === "note" ? block(target.doc, q) : null),
    [target, q, preview],
  );
  return (
    <div
      className="finder"
      data-preview={preview && !!item}
      data-mobile={mobile && !!item}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "p") {
          e.preventDefault();
          flip();
        }
        if (e.target !== input.current) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          if (hits.length)
            select(
              (current + (e.key === "ArrowDown" ? 1 : -1) + hits.length) %
                hits.length,
            );
        }
        if (e.key === "Enter") {
          e.preventDefault();
          if (asking) {
            close();
            askAI({ prompt: text, id: target?.id });
            return;
          }
          visit(e.metaKey || e.ctrlKey);
        }
      }}
    >
      <div className="finder-top">
        {mobile ? (
          <Button
            size="icon"
            variant="ghost"
            aria-label={tr("返回结果")}
            onClick={() => inspect(false)}
          >
            <ArrowLeft />
          </Button>
        ) : (
          <Search />
        )}
        <Input
          ref={input}
          autoFocus
          plain
          role="combobox"
          aria-label={tr("搜索")}
          aria-controls="search-list"
          aria-expanded={true}
          aria-activedescendant={item ? "hit-" + current : undefined}
          placeholder={tr("搜索标题和正文…")}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            reset();
          }}
        />
        <Button
          size="icon"
          variant="ghost"
          className="preview-toggle"
          aria-label={tr("切换预览")}
          aria-pressed={preview}
          disabled={!item}
          onClick={flip}
        >
          <PanelRight />
        </Button>
        <div role="tablist" className="flex gap-1">
          {["搜索", "问 AI"].map((k, j) => (
            <Button
              role="tab"
              key={k}
              aria-selected={asking === !!j}
              size="sm"
              variant={asking === !!j ? "secondary" : "ghost"}
              onClick={() => {
                ask(!!j);
                input.current?.focus();
              }}
            >
              {tr(k)}
            </Button>
          ))}
        </div>
        {menu(
          "筛选",
          types,
          filter,
          (v) => {
            limit(v);
            reset();
          },
          true,
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label={tr("关闭搜索")}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      <div className="finder-body">
        <div
          className="finder-left"
          style={
            asking ? { gridTemplateRows: "auto 44px minmax(0,1fr)" } : undefined
          }
        >
          {asking && (
            <div className="p-3 grid gap-2 border-b border-border text-sm">
              <span>{tr("从搜索结果中选择上下文，再发送到 AI 面板。")}</span>
              <div className="flex flex-wrap gap-1">
                <Button
                  size="sm"
                  onClick={() => {
                    close();
                    askAI({ prompt: text, id: target?.id });
                  }}
                >
                  {tr("转到 AI 面板")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    close();
                    askAI({ prompt: text });
                  }}
                >
                  {tr("仅发送问题")}
                </Button>
              </div>
            </div>
          )}
          <div className="finder-summary">
            <span aria-live="polite">
              {tr(filter === "all" ? "搜索结果" : types[filter])} ({hits.length}
              )
            </span>
            <Popover open={options} onOpenChange={showOptions}>
              <PopoverTrigger
                render={
                  <Button
                    size="sm"
                    variant={within || area !== "all" ? "secondary" : "ghost"}
                    aria-label={tr("搜索范围和常用搜索")}
                  />
                }
              >
                {tr(area === "all" ? "范围" : areas[area])}
                {within ? " · " + scopeName(within).slice(0, 8) : ""}
              </PopoverTrigger>
              <PopoverContent className="grid gap-3 w-72 max-h-[65dvh] overflow-auto text-sm">
                <label className="grid gap-1">
                  {tr("搜索范围")}
                  <FieldSelect
                    className="border rounded-md p-2 w-full"
                    value={within}
                    change={(nextValue) => {
                      setWithin(nextValue);
                      reset();
                    }}
                  >
                    <option value="">{tr("工作区")}</option>
                    {items
                      .filter((r) => r.kind !== "shortcut")
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {path(r).map(name).join(" / ")}
                        </option>
                      ))}
                  </FieldSelect>
                </label>
                <label className="grid gap-1">
                  {tr("匹配位置")}
                  <FieldSelect
                    className="border rounded-md p-2 w-full"
                    value={area}
                    change={(nextValue) => {
                      setArea(nextValue as SearchArea);
                      reset();
                    }}
                  >
                    {Object.entries(areas).map(([key, title]) => (
                      <option key={key} value={key}>
                        {tr(title)}
                      </option>
                    ))}
                  </FieldSelect>
                </label>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    !q ||
                    saved.some(
                      (s) => JSON.stringify(s) === JSON.stringify(settings),
                    )
                  }
                  onClick={() => persist([...saved, settings])}
                >
                  {tr("保存为常用搜索")}
                </Button>
                {saved.map((s, i) => (
                  <div className="flex items-center gap-1" key={i}>
                    <Button
                      className="flex-1 min-w-0 h-auto justify-start text-left"
                      variant="ghost"
                      onClick={() => apply(s)}
                    >
                      <span className="truncate">
                        {s.text}
                        <br />
                        <small>
                          {scopeName(s.within)} · {tr(areas[s.area])} ·{" "}
                          {tr(types[s.filter])}
                        </small>
                      </span>
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={tr("删除常用搜索")}
                      onClick={() => persist(saved.filter((v) => v !== s))}
                    >
                      <X />
                    </Button>
                  </div>
                ))}
              </PopoverContent>
            </Popover>
            {menu("排序", sorts, sort, (v) => {
              order(v);
              reset();
            })}
          </div>
          <ScrollArea
            rootClassName=""
            horizontal
            className="finder-list"
            id="search-list"
            role="listbox"
            aria-label={tr("搜索结果")}
            ref={results}
          >
            {hits.map((r, i) => {
              const Icon = icons[r.kind],
                snippet = index.snippet(r, q, area),
                time = times.get(r.id);
              return (
                <Button
                  key={r.id}
                  id={"hit-" + i}
                  role="option"
                  aria-selected={i === current}
                  tabIndex={-1}
                  variant="plain"
                  className="finder-hit"
                  onMouseMove={() => {
                    if (i !== current) select(i);
                  }}
                  onClick={(e) => {
                    if (asking) {
                      close();
                      askAI({ prompt: text, id: r.id });
                      return;
                    }
                    if (narrow() && !mobile) {
                      input.current?.blur();
                      select(i);
                      toggle(true);
                      inspect(true);
                    } else if (
                      (e.ctrlKey || e.metaKey) &&
                      (r.kind === "note" || r.kind === "table")
                    )
                      window.open("#" + r.id, "_blank", "noopener,noreferrer");
                    else go(r);
                  }}
                >
                  <PageIcon item={r} fallback={<Icon />}/>
                  <span className="hit-copy">
                    <b>{highlight(name(r), q)}</b>
                    <small>
                      {trail(r)}
                      {time
                        ? "  ·  " + tr("编辑于") + " " + dateFormat.format(time)
                        : ""}
                    </small>
                    {snippet && <span>{highlight(snippet, q)}</span>}
                  </span>
                  {r.favorite && <Star className="ml-auto" />}
                </Button>
              );
            })}
            {!hits.length && (
              <div className="finder-empty">
                <SearchX />
                <b>{tr("没有匹配的内容")}</b>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setArea("all");
                    setWithin("");
                    limit("all");
                    setText("");
                    reset();
                    input.current?.focus();
                  }}
                >
                  {tr("清除搜索")}
                </Button>
              </div>
            )}
          </ScrollArea>
        </div>
        {preview && item && (
          <div
            className="finder-preview"
            aria-label={tr("搜索预览")}
            role="region"
          >
            <div className="preview-bar">
              <span>{trail(item)}</span>
              {link && (
                <>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title={tr("复制本地地址")}
                    aria-label={tr("复制本地地址")}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(link);
                        report(tr("已复制"));
                      } catch {
                        report(tr("复制失败"));
                      }
                    }}
                  >
                    {feedback === tr("已复制") ? <Check /> : <Link2 />}
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title={tr("在新标签页打开")}
                    aria-label={tr("在新标签页打开")}
                    onClick={() => visit(true)}
                  >
                    <ArrowUpRight />
                  </Button>
                </>
              )}
            </div>
            <ScrollArea
              rootClassName=""
              horizontal
              className="preview-page"
              ref={article}
              tabIndex={0}
            >
              <h2>{highlight(name(target ?? item), q)}</h2>
              {!target && tr("原资源已移入回收站，恢复后可以重新打开。")}
              {locations.length > 0 && (
                <div className="grid gap-1 my-2">
                  {locations.slice(0, shown).map((hit, i) => (
                    <Button
                      key={i}
                      size="sm"
                      variant="outline"
                      className="justify-start min-w-0 max-w-full overflow-hidden"
                      onClick={() => jump(item, hit)}
                    >
                      {tr(areas[hit.area])}{" "}
                      {hit.recordId && item.kind === "table"
                        ? item.rows.findIndex(
                            (row) => row.id === hit.recordId,
                          ) + 1
                        : ""}{" "}
                      ↗{" "}
                      <span className="truncate">{hit.text.slice(0, 120)}</span>
                    </Button>
                  ))}
                </div>
              )}
              {locations.length > shown && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => showMore(shown + 50)}
                >
                  {tr("更多")} ({locations.length - shown})
                </Button>
              )}
              {documentPreview}
              {rows && (
                <div className="search-grid sheet">
                  <table>
                    <tbody>
                      {rows.map((row, i) => (
                        <tr key={i}>
                          {row.map((v, j) =>
                            i ? (
                              <td key={j}>{highlight(v, q)}</td>
                            ) : (
                              <th key={j}>{highlight(v, q)}</th>
                            ),
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {target?.kind === "folder" &&
                items
                  .filter((r) => r.parent === target.id)
                  .map((r) => (
                    <Button
                      className="w-full justify-start"
                      key={r.id}
                      variant="ghost"
                      onClick={() => open(r)}
                    >
                      <span className="truncate">{name(r)}</span>
                    </Button>
                  ))}
            </ScrollArea>
            <Button className="mobile-open" onClick={() => visit()}>
              {tr("打开")}
            </Button>
          </div>
        )}
      </div>
      <div className="finder-foot">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd>
          {tr("选择结果")}
        </span>
        <span>
          <kbd>↵</kbd>
          {tr("打开")}
        </span>
        {link && (
          <span>
            <kbd>{navigator.platform.includes("Mac") ? "⌘" : "Ctrl"} ↵</kbd>
            {tr("在新标签页打开")}
          </span>
        )}
        <span aria-live="polite">{feedback}</span>
        <span className="ml-auto">
          <kbd>Esc</kbd>
          {tr("关闭")}
        </span>
      </div>
    </div>
  );
}
