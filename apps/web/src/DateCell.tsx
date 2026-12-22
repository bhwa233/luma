import { tr, locale } from "./i18n";
import { useState, type CSSProperties } from "react";
import { zhCN } from "date-fns/locale/zh-CN";
import { Calendar } from "./ui/calendar";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { dateValue, localDay } from "./field-values";

export function DateCell({
  anchor,
  label,
  value,
  save,
  close,
}: {
  anchor: CSSProperties;
  label: string;
  value: string;
  save: (v: string) => void;
  close: () => void;
}) {
  const [text, setText] = useState(value);
  const [month, setMonth] = useState(() => dateValue(value) ?? new Date());
  const day = dateValue(text);
  function commit(v: string) {
    save(v);
    close();
  }
  return (
    <Popover
      open
      onOpenChange={(open, details) => {
        if (!open && details.reason !== "trigger-press") close();
      }}
    >
      <PopoverTrigger
        className="absolute opacity-0"
        style={anchor}
        aria-label={tr("选择日期")}
      />
      <PopoverContent
        align="start"
        aria-label={tr("日期选择")}
        className="w-72 max-h-[var(--available-height)] overflow-auto gap-2 p-3"
      >
        <Input
          autoFocus
          aria-label={label}
          value={text}
          placeholder="YYYY-MM-DD"
          aria-invalid={!!text && !day}
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            const d = dateValue(v);
            if (d) setMonth(d);
          }}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.nativeEvent.isComposing &&
              (!text || day)
            )
              commit(text);
          }}
        />
        {text && !day && (
          <small role="alert">{tr("请输入有效日期，格式为 YYYY-MM-DD")}</small>
        )}
        <Calendar
          mode="single"
          locale={locale === "en" ? undefined : zhCN}
          weekStartsOn={1}
          month={month}
          onMonthChange={setMonth}
          selected={day}
          required
          onSelect={(d) => commit(localDay(d))}
          formatters={
            locale === "en"
              ? undefined
              : {
                  formatCaption: (d) =>
                    d.getFullYear() +
                    tr(" 年 ") +
                    (d.getMonth() + 1) +
                    tr(" 月"),
                  formatWeekdayName: (d) => tr("日一二三四五六")[d.getDay()],
                }
          }
          className="w-full p-0 [--cell-size:2rem]"
          classNames={{
            month: "flex w-full flex-col gap-1",
            nav: "absolute top-0 right-0 flex gap-1",
            month_caption: "flex items-center h-8",
            week: "mt-1 flex w-full",
          }}
        />
        <div className="flex justify-between border-t border-border pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => commit(localDay(new Date()))}
          >
            {tr("今天")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => commit("")}>
            {tr("清空")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
