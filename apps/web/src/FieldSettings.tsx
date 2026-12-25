import { OptionValue } from "./OptionValue";
import { useState, type ReactNode, type CSSProperties } from "react";
import {
  MapPin,
  MousePointerClick,
  Type,
  Hash,
  CalendarDays,
  SquareCheck,
  Link,
  Paperclip,
  FileText,
  CircleDot,
  ListChecks,
  Link2,
  Search,
  Sigma,
  Check,
  ChevronRight,
} from "lucide-react";
import { zhCN } from "date-fns/locale/zh-CN";
import type { Field } from "@luma/contracts";
import { tr, locale } from "./i18n";
import { dateValue, localDay } from "./field-values";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Calendar } from "./ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

type Kind = Field["type"] | "status";
export const fieldIcons = {
  location: MapPin,
  button: MousePointerClick,
  text: Type,
  number: Hash,
  date: CalendarDays,
  check: SquareCheck,
  url: Link,
  attachment: Paperclip,
  note: FileText,
  choice: CircleDot,
  status: CircleDot,
  multi: ListChecks,
  relation: Link2,
  lookup: Search,
  formula: Sigma,
};
const groups: [string, Kind[]][] = [
  [tr("基础"), ["text", "number", "date", "check", "url", "attachment"]],
  [tr("选择"), ["choice", "multi", "status"]],
  [tr("高级"), ["note", "relation", "lookup", "formula", "location", "button"]],
];
export function TypeMenu({
  allowed,
  value,
  labels,
  change,
}: {
  value: Kind;
  allowed?: Kind[];
  labels: Record<Kind, string>;
  change: (v: Kind) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, search] = useState("");
  const Icon = fieldIcons[value];
  const matches = (kind: Kind) =>
    (!allowed || allowed.includes(kind)) &&
    labels[kind].toLowerCase().includes(query.trim().toLowerCase());
  const first = groups.flatMap(([, types]) => types).find(matches);
  function choose(kind: Kind) {
    if (kind !== value) change(kind);
    setOpen(false);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        search("");
      }}
    >
      <PopoverTrigger className="field-action" aria-label={tr("字段类型")}>
        <span>{tr("字段类型")}</span>
        <Icon />
        {labels[value]}
        <ChevronRight />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="field-menu w-60 p-1.5 gap-1"
        onKeyDown={(e) => {
          if (
            !["ArrowDown", "ArrowUp"].includes(e.key) ||
            e.nativeEvent.isComposing
          )
            return;
          const targets = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>(
              "input,[role=option]",
            ),
          );
          const current = targets.indexOf(
            document.activeElement as HTMLElement,
          );
          if (current < 0) return;
          e.preventDefault();
          targets[
            (current + (e.key === "ArrowDown" ? 1 : -1) + targets.length) %
              targets.length
          ].focus();
        }}
      >
        <Input
          autoFocus
          placeholder={tr("搜索字段类型")}
          aria-label={tr("搜索类型")}
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (first) choose(first);
            }
          }}
        />
        <div
          role="listbox"
          aria-label={tr("选择类型")}
          className="min-h-0 overflow-auto"
        >
          {groups.map(
            ([name, types]) =>
              types.some(matches) && (
                <div key={name} role="group" aria-label={name}>
                  <div className="text-xs text-muted-foreground px-2 pt-2 pb-1">
                    {name}
                  </div>
                  {types.filter(matches).map((kind) => {
                    const KindIcon = fieldIcons[kind];
                    return (
                      <Button
                        key={kind}
                        role="option"
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="w-full justify-start"
                        aria-selected={kind === value}
                        onClick={() => choose(kind)}
                      >
                        <KindIcon />
                        {labels[kind]}
                        {kind === value && <Check className="ml-auto" />}
                      </Button>
                    );
                  })}
                </div>
              ),
          )}
          {!first && (
            <div className="p-3 text-muted-foreground">
              {tr("没有匹配的字段类型")}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function ToggleRow({
  label,
  on,
  disabled,
  toggle,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  toggle: () => void;
}) {
  return (
    <Button
      type="button"
      variant="plain"
      className="field-action"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={toggle}
    >
      <span>{label}</span>
      <i className="field-switch" />
    </Button>
  );
}

export const tint = (color: string) =>
  ({ "--option-color": color }) as CSSProperties;
export type Choice = { id: string; color: string; value: string };
export function ChoiceDefault({
  status,
  items,
  selected,
  set,
  multiple,
}: {
  status?: boolean;
  items: Choice[];
  selected: string[];
  set: (v: string[]) => void;
  multiple: boolean;
}) {
  const [open, show] = useState(false);
  const valid = items.filter((item) => item.value.trim());
  const defaults = valid.filter((item) => selected.includes(item.id));
  const tag = (item: Choice) => (
    <OptionValue
      key={item.id}
      value={item.value.trim()}
      colors={[item.color]}
      status={status}
    />
  );
  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger className="field-action" aria-label={tr("默认值")}>
        <span>{tr("默认值")}</span>
        <span className="field-tags">
          {defaults.length ? defaults.map(tag) : tr("无")}
        </span>
        <ChevronRight />
      </PopoverTrigger>
      <PopoverContent align="end" className="field-menu gap-0.5 w-56 p-1">
        <Button
          type="button"
          size="sm"
          className="justify-start"
          variant="ghost"
          onClick={() => {
            set([]);
            show(false);
          }}
        >
          {tr("无")}
          {!defaults.length && <Check className="ml-auto" />}
        </Button>
        {valid.map((item) => {
          const checked = selected.includes(item.id);
          return (
            <Button
              key={item.id}
              type="button"
              size="sm"
              className="justify-start"
              variant="ghost"
              aria-pressed={checked}
              onClick={() => {
                if (!multiple) {
                  set([item.id]);
                  show(false);
                } else
                  set(
                    checked
                      ? selected.filter((id) => id !== item.id)
                      : [...selected, item.id],
                  );
              }}
            >
              {tag(item)}
              {checked && <Check className="ml-auto" />}
            </Button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
export function DefaultValue({
  type,
  value,
  change,
}: {
  type: Kind;
  value: string;
  change: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const label = tr("默认值");
  if (type === "check")
    return (
      <ToggleRow
        label={label}
        on={value === "1" || value === "true"}
        toggle={() => change(value === "1" || value === "true" ? "" : "1")}
      />
    );
  if (type === "date") {
    const select = (v: string) => {
      change(v);
      setOpen(false);
    };
    const day = dateValue(value);
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className="field-action" aria-label={label}>
          <span>{label}</span>
          {value === "@today" ? tr("今天") : value || tr("无")}
          <ChevronRight />
        </PopoverTrigger>
        <PopoverContent align="end" className="field-menu w-fit p-1">
          <Calendar
            mode="single"
            locale={locale === "en" ? undefined : zhCN}
            defaultMonth={day}
            selected={day}
            onSelect={(v) => select(v ? localDay(v) : "")}
          />
          <div className="flex justify-between">
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={() => select("")}
            >
              {tr("清空")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={() => select("@today")}
            >
              {tr("今天")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    );
  }
  return (
    <label className="field-line">
      {label}
      <Input
        plain
        inputMode={type === "number" ? "decimal" : "text"}
        aria-label={label}
        placeholder={tr("无")}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
export function Setting({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="field-line">
      <span>{label}</span>
      {children}
    </div>
  );
}
