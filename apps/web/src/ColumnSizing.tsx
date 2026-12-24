import { useState } from "react";
import {
  MoveHorizontal,
  Columns3,
  Maximize2,
  RotateCcw,
  Ruler,
} from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { tr } from "./i18n";
import { minWidth, maxWidth, type WidthAction } from "./column-widths";

export type SizeTarget = {
  fieldId: string;
  viewId: string;
  title: string;
  width: number;
  mobile: boolean;
};
export function widthMenu(
  multiple: boolean,
  disabled: boolean,
  fit: () => void,
  all: () => void,
  exact?: () => void,
) {
  return [
    {
      icon: MoveHorizontal,
      label: tr(multiple ? "选中列自适应" : "自适应列宽"),
      disabled,
      run: fit,
    },
    { icon: Columns3, label: tr("所有列自适应"), disabled, run: all },
    ...(exact
      ? [{ icon: Ruler, label: tr("设置列宽…"), disabled, run: exact }]
      : []),
  ];
}

export function WidthSettings({
  resize,
}: {
  resize: (mode: WidthAction) => void;
}) {
  return (
    <>
      <small>{tr("列宽")}</small>
      <div className="grid gap-0.5">
        {(
          [
            ["fit", Columns3, "所有列自适应"],
            ["equal", MoveHorizontal, "均分列宽"],
            ["window", Maximize2, "适应窗口宽度"],
            ["reset", RotateCcw, "恢复默认列宽"],
          ] as const
        ).map(([mode, Icon, text]) => (
          <Button
            type="button"
            key={mode}
            size="sm"
            variant="ghost"
            className="justify-start"
            onClick={() => resize(mode)}
          >
            <Icon />
            {tr(text)}
          </Button>
        ))}
      </div>
    </>
  );
}

export function WidthDialog({
  target,
  close,
  apply,
}: {
  target: SizeTarget;
  close: () => void;
  apply: (value: number | "one" | "all") => void;
}) {
  const [value, set] = useState(String(target.width));
  const valid =
    Number.isInteger(+value) && +value >= minWidth && +value <= maxWidth;
  const mobile = target.mobile;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className={
          mobile
            ? "top-auto bottom-0 translate-y-0 max-w-full rounded-b-none pb-[max(16px,env(safe-area-inset-bottom))]"
            : "sm:max-w-[340px]"
        }
      >
        <DialogTitle className="truncate pr-7">
          {mobile ? target.title : tr("设置列宽")}
        </DialogTitle>
        <DialogDescription
          className={mobile ? "sr-only" : "flex justify-between gap-3"}
        >
          {tr("字段名称")}
          <strong className="truncate text-foreground">{target.title}</strong>
        </DialogDescription>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) apply(+value);
          }}
          className="grid! gap-3"
        >
          {mobile && (
            <div className="grid divide-y divide-border rounded-lg border border-border">
              {widthMenu(
                false,
                false,
                () => apply("one"),
                () => apply("all"),
              ).map(({ icon: Icon, label, run }) => (
                <Button
                  key={label}
                  variant="ghost"
                  type="button"
                  className="justify-start h-11"
                  onClick={run}
                >
                  <Icon />
                  {label}
                </Button>
              ))}
            </div>
          )}
          <label className="grid gap-2 text-xs text-muted-foreground">
            {tr(mobile ? "设置列宽" : "列宽")}
            <span className="relative">
              <Input
                aria-label={tr("列宽")}
                autoFocus={!mobile}
                type="number"
                inputMode="numeric"
                min={minWidth}
                max={maxWidth}
                required
                value={value}
                onFocus={(e) => e.target.select()}
                onChange={(e) => set(e.target.value)}
                aria-invalid={!valid}
                className="pr-9! text-foreground"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2">
                px
              </span>
            </span>
            {!valid && (
              <span role="alert">
                {minWidth} – {maxWidth} px
              </span>
            )}
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={close}>
              {tr("取消")}
            </Button>
            <Button type="submit" disabled={!valid}>
              {tr("确定")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
