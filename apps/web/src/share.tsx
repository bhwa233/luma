import { recordCount, shareLanguage } from "@luma/contracts/share-language";
import "./share.css";
import { useState, useEffect, useMemo, type ReactNode } from "react";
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
  const dialog = document.createElement("dialog");
  dialog.ariaLabel = t("记录详情");
  document.body.appendChild(dialog);
  const dismiss = document.createElement("button");
  dismiss.ariaLabel = close;
  dismiss.textContent = "×";
  dismiss.onclick = () => dialog.close();
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };
  for (const row of rows) {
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
      dialog.replaceChildren(dismiss, list);
      dialog.showModal();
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
              <Button variant="plain" key={v} onClick={() => setFilter(v)}>
                {heads[field].dataset.type === "check"
                  ? v === "1"
                    ? "☑"
                    : "☐"
                  : v || t("空值")}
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
