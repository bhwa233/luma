import { useState } from "react";
import { Check, Ellipsis, Trash2 } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import { tr } from "./i18n";
import { palette, validColor } from "./optionColors";

export function OptionColor({
  value,
  index,
  reset,
  name,
  rename,
  remove,
  onChange,
}: {
  value: string;
  index: number;
  reset: string;
  name: string;
  rename: (v: string) => void;
  remove: () => void;
  onChange: (color: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const hex = "#" + draft.trim().replace(/^#/, "");
  function choose(color: string) {
    if (!validColor(color)) return;
    onChange(color.toLowerCase());
    setOpen(false);
  }
  const label = tr("选项颜色") + " " + (index + 1);
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        if (v) setDraft(value);
        setOpen(v);
      }}
    >
      <PopoverTrigger
        render={<Button type="button" variant="ghost" size="icon-xs" />}
        title={tr("更多")}
        aria-label={label}
        className="option-more"
      >
        <Ellipsis />
      </PopoverTrigger>
      <PopoverContent
        aria-label={tr("选择颜色")}
        align="start"
        side="right"
        sideOffset={24}
        className="field-menu w-[264px] max-w-[calc(100vw-24px)] p-3"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
            e.stopPropagation();
            e.preventDefault();
            if (e.target.name === "hex") choose(hex);
            else setOpen(false);
          }
        }}
      >
        <Input
          aria-label={tr("选项名称")}
          value={name}
          onChange={(e) => rename(e.target.value.replace(/[,，]/g, ""))}
        />
        <small className="text-muted-foreground">{tr("选择颜色")}</small>
        <div className="grid grid-cols-8 gap-1.5">
          {palette.map((color) => (
            <Button
              type="button"
              key={color}
              aria-label={color}
              aria-pressed={value.toLowerCase() === color}
              size="icon-sm"
              variant="ghost"
              className="size-6 rounded-full text-white hover:text-white hover:ring-2 ring-offset-2 ring-offset-popover ring-foreground/35"
              style={{ backgroundColor: color }}
              onClick={() => choose(color)}
            >
              {value.toLowerCase() === color && (
                <Check className="drop-shadow-sm" />
              )}
            </Button>
          ))}
        </div>
        <div className="flex gap-1 items-center">
          <Input
            name="hex"
            className="font-mono text-xs"
            aria-label={tr("自定义颜色")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={7}
            placeholder="#3B82F6"
            aria-invalid={!validColor(hex)}
          />
          <Button
            type="button"
            size="icon-sm"
            disabled={!validColor(hex)}
            aria-label={tr("应用颜色")}
            onClick={() => choose(hex)}
          >
            <Check />
          </Button>
        </div>
        {!validColor(hex) && (
          <small className="text-muted-foreground">
            {tr("请输入六位十六进制颜色")}
          </small>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => choose(reset)}
        >
          {tr("恢复默认颜色")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          className="justify-start text-red-500 hover:text-red-500"
          onClick={() => {
            setOpen(false);
            remove();
          }}
        >
          <Trash2 />
          {tr("删除选项")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
