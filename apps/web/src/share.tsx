import { useLink, revealLinked } from "./link-runtime";
import { useRef } from "react";
import type { PublicGrid } from "../../worker/src/shared-note";
import Papa from "papaparse";
import { download } from "./download";
import { ChevronRight, Download } from "lucide-react";
import { recordCount, shareLanguage } from "@luma/contracts/share-language";
import "./share.css";
import {
  Fragment,
  useState,
  useEffect,
  useMemo,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  Check,
  Link2,
  Ellipsis,
  Printer,
  Sun,
  Moon,
  Monitor,
  ListFilter,
  ArrowUpDown,
  Search,
  Maximize2,
  Minimize2,
  X,
  List,
  Table2,
  Calendar,
  Type,
  CircleDot,
  Tags,
  Hash,
  SquareCheck,
  Copy,
  ChevronDown,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

const en = document.documentElement.lang === "en";
const t = shareLanguage(en);
const main = document.querySelector("main")!;
const close = t("关闭");
function mount(element: Element, node: ReactNode) {
  createRoot(element).render(node);
}
function CopyButton({ code }: { code?: string }) {
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (feedback) {
      const timer = setTimeout(() => setFeedback(""), 1800);
      return () => clearTimeout(timer);
    }
  }, [feedback]);
  const label = code === undefined ? t("复制链接") : t("复制代码");
  return (
    <Button
      variant="plain"
      title={label}
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code ?? location.href);
          setFeedback(t("已复制"));
        } catch {
          setFeedback(t("复制失败"));
        }
      }}
    >
      {code === undefined ? <Link2 /> : <Copy />}
      <span className="caption">{label}</span>
      {feedback && (
        <span className="toast" role="status">
          {feedback}
        </span>
      )}
    </Button>
  );
}

function Menu({
  title,
  children,
  icon,
  active = false,
  hide = false,
}: {
  title: string;
  children: ReactNode;
  icon: ReactNode;
  active?: boolean;
  hide?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        title={title}
        aria-label={title}
        className={active ? "active" : ""}
      >
        {icon}
        {!hide && <span className="caption">{title}</span>}
      </PopoverTrigger>
      <PopoverContent align="end" aria-label={title}>
        <div className="line">
          <strong>{title}</strong>
          <Button
            variant="plain"
            aria-label={close}
            onClick={() => setOpen(false)}
          >
            <X />
          </Button>
        </div>
        {children}
      </PopoverContent>
    </Popover>
  );
}

function Actions() {
  const [theme, setTheme] = useState("auto");
  return (
    <>
      <CopyButton />
      <Menu title={t("更多")} icon={<Ellipsis />} hide>
        {(
          [
            ["auto", t("跟随系统"), Monitor],
            ["light", t("浅色"), Sun],
            ["dark", t("深色"), Moon],
          ] as const
        ).map(([key, label, Icon]) => (
          <Button
            variant="plain"
            key={key}
            aria-pressed={theme === key}
            onClick={() => {
              setTheme(key);
              document.documentElement.dataset.theme = key;
            }}
          >
            <Icon />
            {label}
            {theme === key && <Check />}
          </Button>
        ))}
        <Button variant="plain" onClick={() => window.print()}>
          <Printer />
          {t("打印或另存为 PDF")}
        </Button>
      </Menu>
    </>
  );
}
mount(document.getElementById("actions")!, <Actions />);

function enhanceArticle() {
  for (const pre of document.querySelectorAll("pre")) {
    const slot = document.createElement("div");
    pre.parentNode!.insertBefore(slot, pre);
    slot.className = "code-actions";
    mount(slot, <CopyButton code={pre.textContent ?? ""} />);
  }
  const headings = Array.from(
    main.querySelectorAll<HTMLElement>("article :is(h1,h2,h3,h4,h5,h6)"),
  );
  if (!headings.length) return;
  const nav = document.createElement("nav");
  nav.ariaLabel = t("目录");
  const links = headings.map((h, i) => {
    h.id = "section-" + (i + 1);
    const link = document.createElement("a");
    link.href = "#" + h.id;
    link.textContent = h.textContent;
    link.ariaLabel = h.textContent;
    link.onclick = () => {
      for (let parent = h.parentElement; parent; parent = parent.parentElement)
        if (parent instanceof HTMLDetailsElement) parent.open = true;
    };
    nav.appendChild(link);
    return link;
  });
  main.appendChild(nav);
  function highlight() {
    let current = 0;
    headings.forEach((h, i) => {
      if (h.offsetHeight && h.getBoundingClientRect().top < 115) current = i;
    });
    links.forEach((a, i) => a.classList.toggle("current", i === current));
  }
  highlight();
  window.addEventListener("scroll", highlight, { passive: true });
  if (location.hash) links.find((a) => a.hash === location.hash)?.click();
}

function recordDetails() {
  const dialog = document.createElement("dialog");
  dialog.ariaLabel = t("记录详情");
  dialog.className = "visitor-record";
  const back = document.createElement("button");
  back.className = "visitor-back";
  back.textContent =
    document.documentElement.lang === "en" ? "← Back to list" : "← 返回列表";
  back.onclick = () => dialog.close();
  const footer = document.createElement("button");
  footer.className = "visitor-close";
  footer.textContent = close;
  footer.onclick = () => dialog.close();
  const title = document.createElement("h2");
  document.body.appendChild(dialog);
  const dismiss = document.createElement("button");
  dismiss.ariaLabel = close;
  dismiss.textContent = "×";
  dismiss.onclick = () => dialog.close();
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };
  return (list: HTMLElement) => {
    const first = list.querySelector("dd");
    const heading = first?.textContent?.trim();
    const promote =
      !!heading &&
      heading !== "—" &&
      !first?.childElementCount &&
      heading.length <= 90;
    title.textContent = promote ? heading : t("记录详情");
    list.classList.toggle("record-title-promoted", promote);
    dialog.replaceChildren(dismiss, back, title, list, footer);
    dialog.scrollTop = 0;
    dialog.showModal();
  };
}

function enhanceTable(table: HTMLTableElement) {
  const heads = Array.from(table.tHead!.rows[0].cells);
  const names = heads.map((h) => h.textContent ?? "");
  const icons: Record<string, typeof Type> = {
    choice: CircleDot,
    multi: Tags,
    date: Calendar,
    number: Hash,
    check: SquareCheck,
    url: Link2,
  };
  heads.forEach((h) => {
    const Icon = icons[h.dataset.type!] ?? Type;
    const slot = document.createElement("span");
    h.insertBefore(slot, h.firstChild);
    mount(slot, <Icon />);
  });
  const body = table.tBodies[0],
    rows = Array.from(body.rows);
  const details = recordDetails();
  const colors = heads.map(() => new Map<string, string>());
  const statuses = new Set<number>();
  for (const row of rows) {
    Array.from(row.cells).forEach((cell, i) => {
      if (cell.querySelector(".pill.status")) statuses.add(i);
      cell
        .querySelectorAll<HTMLElement>(".pill")
        .forEach((pill) =>
          colors[i]?.set(
            pill.textContent?.trim() ?? "",
            pill.style.getPropertyValue("--tint").trim(),
          ),
        );
    });
    row.tabIndex = 0;
    row.setAttribute("aria-haspopup", "dialog");
    function show() {
      const list = document.createElement("dl");
      Array.from(row.cells).forEach((cell, i) => {
        const dt = document.createElement("dt"),
          dd = document.createElement("dd");
        dt.textContent = names[i];
        cell.childNodes.forEach((n) => dd.appendChild(n.cloneNode(true)));
        list.appendChild(dt);
        list.appendChild(dd);
      });
      details(list);
    }
    row.onclick = (e) => {
      if (!(e.target as Element).closest("a") && !getSelection()?.toString())
        show();
    };
    row.onkeydown = (e) => {
      if (e.target === row && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        show();
      }
    };
  }
  const value = (row: HTMLTableRowElement, i: number) =>
    row.cells[i].dataset.value ?? "";
  const collator = new Intl.Collator(document.documentElement.lang, {
    numeric: true,
  });
  const filterDefault = Math.max(
    0,
    heads.findIndex((h) =>
      ["choice", "multi", "check"].includes(h.dataset.type!),
    ),
  );
  function Tools() {
    const [grid, setGrid] = useState(false),
      [wide, setWide] = useState(false);
    const [searching, setSearching] = useState(false),
      [query, setQuery] = useState("");
    const [field, setField] = useState(filterDefault),
      [filter, setFilter] = useState<string | null>(null);
    const [sort, setSort] = useState(-1),
      [desc, setDesc] = useState(false);
    const multi = heads[field]?.dataset.type === "multi";
    const options = (row: HTMLTableRowElement) =>
      multi ? value(row, field).split("，") : [value(row, field)];
    const choices = useMemo(
      () => Array.from(new Set(rows.flatMap(options))),
      [field],
    );
    useEffect(() => {
      main.classList.toggle("grid", grid);
      main.classList.toggle("wide", wide);
    }, [grid, wide]);
    useEffect(() => {
      const term = query.trim().toLocaleLowerCase();
      const ordered = [...rows];
      if (sort >= 0)
        ordered.sort((a, b) => {
          const x = value(a, sort),
            y = value(b, sort);
          if (!x || !y) return Number(!x) - Number(!y);
          return (
            (desc ? -1 : 1) *
            (heads[sort].dataset.type === "number"
              ? Number(x) - Number(y)
              : collator.compare(x, y))
          );
        });
      let count = 0;
      for (const row of ordered) {
        row.hidden =
          (filter !== null && !options(row).includes(filter)) ||
          (!!term &&
            !Array.from(row.cells).some((cell, i) =>
              [value(row, i), cell.textContent ?? ""].some((v) =>
                v.toLocaleLowerCase().includes(term),
              ),
            ));
        if (!row.hidden) count++;
      }
      if (ordered.some((row, i) => body.rows[i] !== row))
        body.replaceChildren(...ordered);
      document.getElementById("count")!.textContent = recordCount(en, count);
    }, [query, field, filter, sort, desc]);
    const search = t("搜索"),
      tableLabel = t("表格视图"),
      listLabel = t("列表视图");
    const zoom = wide ? t("还原") : t("放大");
    function clearSearch() {
      setQuery("");
      setSearching(false);
    }
    return (
      <>
        <strong className="desktop">
          <Table2 />
          {tableLabel}
        </strong>
        <Button
          variant="plain"
          className="mobile"
          onClick={() => setGrid(!grid)}
          title={grid ? listLabel : tableLabel}
        >
          {grid ? <Table2 /> : <List />}
          {grid ? tableLabel : listLabel}
          <ChevronDown />
        </Button>
        <Menu title={t("筛选")} icon={<ListFilter />} active={filter !== null}>
          <div className="tabs">
            {names.map((n, i) => (
              <Button
                variant="plain"
                key={i}
                aria-pressed={i === field}
                onClick={() => {
                  setField(i);
                  setFilter(null);
                }}
              >
                {n}
              </Button>
            ))}
          </div>
          <Button variant="plain" onClick={() => setFilter(null)}>
            {t("全部")}
            {filter === null && <Check />}
          </Button>
          <div className="choices">
            {choices.map((v) => (
              <Button
                variant="plain"
                key={v}
                aria-pressed={filter === v}
                onClick={() => setFilter(v)}
              >
                {heads[field].dataset.type === "check"
                  ? v === "1"
                    ? "☑"
                    : "☐"
                  : v
                    ? tag(v, colors[field]?.get(v), statuses.has(field))
                    : t("空值")}
                {filter === v && <Check />}
              </Button>
            ))}
          </div>
        </Menu>
        <Menu title={t("排序")} icon={<ArrowUpDown />} active={sort >= 0}>
          <Button variant="plain" onClick={() => setSort(-1)}>
            {t("原始顺序")}
            {sort < 0 && <Check />}
          </Button>
          {names.map((n, i) => (
            <div className="line" key={i}>
              <span>{n}</span>
              {[false, true].map((reverse) => (
                <Button
                  variant="plain"
                  key={String(reverse)}
                  aria-label={n + (reverse ? t("降序") : t("升序"))}
                  aria-pressed={sort === i && desc === reverse}
                  onClick={() => {
                    setSort(i);
                    setDesc(reverse);
                  }}
                >
                  {reverse ? <ArrowDown /> : <ArrowUp />}
                </Button>
              ))}
            </div>
          ))}
        </Menu>
        <Button
          variant="plain"
          aria-label={search}
          aria-expanded={searching}
          onClick={() => (searching ? clearSearch() : setSearching(true))}
        >
          <Search />
          <span className="caption">{search}</span>
        </Button>
        <Button
          variant="plain"
          className="desktop"
          title={zoom}
          aria-label={zoom}
          onClick={() => setWide(!wide)}
        >
          {wide ? <Minimize2 /> : <Maximize2 />}
        </Button>
        {searching && (
          <div className="search">
            <Input
              autoFocus
              plain
              type="search"
              placeholder={t("搜索记录")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") clearSearch();
              }}
            />
            <Button variant="plain" aria-label={close} onClick={clearSearch}>
              <X />
            </Button>
          </div>
        )}
      </>
    );
  }
  mount(document.getElementById("tools")!, <Tools />);
}
const table = main.querySelector<HTMLTableElement>(".scroll table");
if (table) enhanceTable(table);
else enhanceArticle();

function tag(label: string, tint?: string, status = false) {
  return tint && /^#[0-9a-f]{6}$/i.test(tint) ? (
    <span
      className={status ? "pill status" : "pill"}
      style={{ "--tint": tint } as CSSProperties}
    >
      {label}
    </span>
  ) : (
    label
  );
}
function EmbeddedTable({
  data,
  details,
}: {
  data: PublicGrid;
  details: ReturnType<typeof recordDetails>;
}) {
  const { columns, rows, title } = data;
  const anchor = useRef<HTMLDivElement>(null);
  const { selection, emit, clear } = useLink(data.link);
  const index = useMemo(() => new Map(rows.map((r, i) => [r, i])), [rows]);
  const selected = (r: string[]) =>
    selection?.indices.has(index.get(r)!) || undefined;
  const numbers = data.link?.numbers;
  function number(r: string[]) {
    const n = numbers?.[index.get(r)!];
    return (
      numbers && (
        <b className="poi-id" data-empty={!n}>
          {n || "—"}
        </b>
      )
    );
  }
  function activate(r: string[]) {
    if (!emit(index.get(r)!)) open(r);
  }

  const tints = useMemo(() => columns.map((c) => new Map(c.tags)), [columns]);
  function renderValue(v: string, i: number) {
    if (!v || !tints[i]?.size) return display(v, i);
    return (columns[i].type === "multi" ? v.split("，") : [v]).map(
      (label, j) => (
        <Fragment key={j}>
          {tag(label, tints[i].get(label), columns[i].status)}
        </Fragment>
      ),
    );
  }
  const [query, search] = useState("");
  const [field, choose] = useState(
    Math.max(
      0,
      columns.findIndex((c) => c.type === "choice" || c.type === "multi"),
    ),
  );
  const [filters, filter] = useState<Record<number, string>>({});
  const [page, go] = useState(0);
  const [limit, show] = useState(10);
  const values = (row: string[], i: number) =>
    columns[i].type === "multi" ? row[i].split("，") : [row[i]];
  const display = (v: string, i: number) =>
    columns[i].type === "check" ? (v === "1" ? "☑" : "☐") : v || "—";
  const choices = useMemo(
    () => Array.from(new Set(rows.flatMap((r) => values(r, field)))),
    [rows, field],
  );
  const matches = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const tests = Object.entries(filters);
    return rows.filter(
      (r) =>
        (selection?.action !== "filter" || selected(r)) &&
        (!q || r.some((v) => v.toLocaleLowerCase().includes(q))) &&
        tests.every(([i, v]) => values(r, +i).includes(v)),
    );
  }, [rows, filters, query, selection]);
  const first = matches.findIndex(selected);
  useEffect(() => {
    if (!selection || selection.local) return;
    const target = Math.max(first, 0);
    go(Math.floor(target / 10));
    show((n) => Math.max(n, target + 10));
  }, [selection, first]);
  const pending = useRef<{ selection: typeof selection; first: number }>();
  useEffect(() => {
    if (
      !selection?.scroll ||
      selection.local ||
      (pending.current?.selection === selection &&
        pending.current.first === first)
    )
      return;
    const frame = requestAnimationFrame(() => {
      const row = Array.from(
        anchor.current?.parentElement?.querySelectorAll("[data-linked=true]") ??
          [],
      ).find((el) => el.getClientRects().length);
      if (row || first < 0) {
        revealLinked(row ?? anchor.current);
        pending.current = { selection, first };
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [selection, first, limit, page]);
  const pages = Math.ceil(matches.length / 10);
  function reset() {
    go(0);
    show(10);
  }
  function setFilter(value?: string) {
    const next = { ...filters };
    if (value === undefined) delete next[field];
    else next[field] = value;
    filter(next);
    reset();
  }
  function open(row: string[]) {
    const list = document.createElement("dl") as HTMLDListElement;
    columns.forEach((c, i) => {
      const name = document.createElement("dt"),
        value = document.createElement("dd");
      name.textContent = c.title;
      if (tints[i].size && row[i]) {
        for (const label of values(row, i)) {
          const chip = document.createElement("span"),
            tint = tints[i].get(label);
          chip.textContent = label;
          if (tint && /^#[0-9a-f]{6}$/i.test(tint)) {
            chip.className = c.status ? "pill status" : "pill";
            chip.style.setProperty("--tint", tint);
          }
          value.appendChild(chip);
        }
      } else value.textContent = display(row[i], i);
      list.appendChild(name);
      list.appendChild(value);
    });
    details(list);
  }
  const active = Object.keys(filters).length;
  return (
    <>
      <div className="grid-title" ref={anchor}>
        {selection?.action === "filter" && (
          <Button
            variant="plain"
            onClick={() => {
              clear();
              reset();
            }}
          >
            清除联动筛选
          </Button>
        )}
        {!!selection?.indices.size && first < 0 && (
          <Button
            variant="plain"
            onClick={() => {
              search("");
              filter({});
            }}
          >
            记录已被筛选，显示记录
          </Button>
        )}
        <Table2 />
        <strong>{title || t("未命名")}</strong>
        <small>{recordCount(en, rows.length)}</small>
        {data.download && (
          <Button
            variant="plain"
            aria-label={en ? "Download CSV" : "下载 CSV"}
            onClick={() => {
              const csv = Papa.unparse(
                { fields: columns.map((c) => c.title), data: matches },
                { escapeFormulae: true },
              );
              download(
                title + ".csv",
                "\uFEFF" + csv,
                "text/csv;charset=utf-8",
              );
            }}
          >
            <Download />
            CSV
          </Button>
        )}
      </div>
      <div className="grid-search">
        <label>
          <Search />
          <Input
            plain
            type="search"
            aria-label={t("搜索记录")}
            placeholder={t("搜索记录")}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              reset();
            }}
          />
        </label>
        <Menu
          icon={<ListFilter />}
          title={t("筛选") + (active ? " (" + active + ")" : "")}
          active={!!active}
        >
          <div className="tabs">
            {columns.map((c, i) => (
              <Button
                key={i}
                variant="plain"
                aria-pressed={field === i}
                onClick={() => choose(i)}
              >
                {c.title}
              </Button>
            ))}
          </div>
          <Button variant="plain" onClick={() => setFilter()}>
            {t("全部")}
            {filters[field] === undefined && <Check />}
          </Button>
          <div className="choices">
            {choices.map((v) => (
              <Button
                key={v}
                variant="plain"
                aria-pressed={filters[field] === v}
                onClick={() => setFilter(v)}
              >
                {v || columns[field].type === "check"
                  ? renderValue(v, field)
                  : t("空值")}
                {filters[field] === v && <Check />}
              </Button>
            ))}
          </div>
        </Menu>
      </div>
      {!!active && (
        <div className="grid-tags">
          {Object.entries(filters).map(([i, v]) => (
            <Button
              key={i}
              variant="plain"
              onClick={() => {
                const next = { ...filters };
                delete next[+i];
                filter(next);
                reset();
              }}
            >
              {columns[+i].title} · {renderValue(v, +i)}
              <X />
            </Button>
          ))}
        </div>
      )}
      {!matches.length ? (
        <p role="status">{t("暂无记录")}</p>
      ) : (
        <>
          <div className="grid-desktop">
            <div className="grid-scroll">
              <table>
                <thead>
                  <tr>
                    {numbers && <th>POI</th>}
                    {columns.map((c, i) => (
                      <th key={i}>{c.title}</th>
                    ))}
                    <th>{t("记录详情")}</th>
                  </tr>
                </thead>
                <tbody>
                  {matches.slice(page * 10, page * 10 + 10).map((row, i) => (
                    <tr
                      key={i}
                      data-linked={selected(row)}
                      onClick={() => activate(row)}
                    >
                      {numbers && <td>{number(row)}</td>}
                      {row.map((v, j) => (
                        <td key={j}>
                          <span title={v} data-type={columns[j].type}>
                            {renderValue(v, j)}
                          </span>
                        </td>
                      ))}
                      <td>
                        <Button
                          variant="plain"
                          onClick={(e) => {
                            e.stopPropagation();
                            open(row);
                          }}
                          aria-label={t("记录详情") + " " + row[0]}
                        >
                          <ChevronRight />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid-pages">
              <small role="status">{recordCount(en, matches.length)}</small>
              <Button
                variant="plain"
                disabled={!page}
                onClick={() => go(page - 1)}
              >
                {en ? "Previous" : "上一页"}
              </Button>
              {page + 1} / {pages}
              <Button
                variant="plain"
                disabled={page + 1 >= pages}
                onClick={() => go(page + 1)}
              >
                {en ? "Next" : "下一页"}
              </Button>
            </div>
          </div>
          <div className="grid-mobile">
            {matches.slice(0, limit).map((row, i) => (
              <div key={i} data-linked={selected(row)} className="linked-row">
                <Button variant="plain" onClick={() => activate(row)}>
                  {number(row)}
                  <span>
                    <strong>{renderValue(row[0], 0)}</strong>
                    <small>
                      {row
                        .map((v, i) => (i && v ? i : 0))
                        .filter(Boolean)
                        .slice(0, 3)
                        .map((i, j) => (
                          <Fragment key={i}>
                            {j > 0 && " · "}
                            {renderValue(row[i], i)}
                          </Fragment>
                        ))}
                    </small>
                  </span>
                </Button>
                <Button
                  variant="plain"
                  aria-label={t("记录详情") + " " + row[0]}
                  onClick={() => open(row)}
                >
                  <ChevronRight />
                </Button>
              </div>
            ))}
            {matches.length > limit && (
              <Button
                variant="plain"
                className="grid-more"
                onClick={() => show(limit + 20)}
              >
                {en ? "Load more" : "加载更多"} ·{" "}
                {recordCount(en, matches.length)}
              </Button>
            )}
          </div>
        </>
      )}
    </>
  );
}
for (const el of main.querySelectorAll<HTMLElement>(
  ".shared-grid[data-grid]",
)) {
  const data = JSON.parse(el.dataset.grid!);
  el.removeAttribute("data-grid");
  mount(el, <EmbeddedTable data={data} details={recordDetails()} />);
}
