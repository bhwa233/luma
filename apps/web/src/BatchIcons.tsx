import { useEffect, useRef, useState } from "react";
import type { Resource, ResourcePatch } from "@luma/contracts";
import { Check, Sparkles } from "lucide-react";
import { Checkbox } from "@base-ui/react/checkbox";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { tr } from "./i18n";
import { Candidates } from "./IconGrid";
import { PageIcon, iconOf } from "./PageIcon";
import { materialize, recommend, type Choice } from "./iconLibrary";

function Tick({
  checked,
  change,
  disabled,
  label,
}: {
  checked: boolean;
  change: (v: boolean) => void;
  disabled: boolean;
  label: string;
}) {
  return (
    <Checkbox.Root
      checked={checked}
      onCheckedChange={change}
      disabled={disabled}
      aria-label={label}
      className="flex size-4 shrink-0 items-center justify-center rounded border border-input data-checked:bg-violet-600 data-checked:text-white"
    >
      <Checkbox.Indicator>
        <Check className="size-3" />
      </Checkbox.Indicator>
    </Checkbox.Root>
  );
}
type Result = { items: Choice[]; value: Choice };
export default function BatchIcons({
  rows,
  apply,
  close,
}: {
  rows: Resource[];
  apply: (
    targets: Resource[],
    patch: ResourcePatch,
    label: string,
  ) => Promise<boolean>;
  close: () => void;
}) {
  const [skip, skipExisting] = useState(true);
  const [omit, exclude] = useState(new Set<string>());
  const [results, set] = useState(new Map<string, Result>());
  const [busy, run] = useState(false);
  const [writing, write] = useState(false);
  const [error, warn] = useState("");
  const job = useRef<AbortController>();
  useEffect(() => () => job.current?.abort(), []);
  const shown = rows.filter((r) => !skip || !iconOf(r));
  const selected = shown.filter((r) => !omit.has(r.id));
  const ready = selected.filter((r) => results.has(r.id));
  const missing = selected.filter((r) => !results.has(r.id));
  const locked = busy || writing;
  async function generate() {
    const controller = (job.current = new AbortController());
    const { signal } = controller;
    run(true);
    warn("");
    try {
      for (let i = 0; i < missing.length; i += 8) {
        const group = missing.slice(i, i + 8);
        const options = await recommend(group, signal);
        if (signal.aborted) return;
        set((old) => {
          const next = new Map(old);
          group.forEach((r, j) =>
            next.set(r.id, { items: options[j], value: options[j][0] }),
          );
          return next;
        });
      }
    } catch {
      if (!signal.aborted) warn(tr("AI 推荐失败，请检查登录或模型设置后重试"));
    } finally {
      if (!signal.aborted) run(false);
    }
  }
  async function save() {
    write(true);
    warn("");
    try {
      const icons = await Promise.all(
        ready.map(async (r) => ({
          id: r.id,
          icon: await materialize(results.get(r.id)!.value),
        })),
      );
      if (await apply(ready, { icons }, tr("批量设置图标"))) close();
      else warn(tr("页面已变化或正在同步，请重新打开后重试"));
    } catch {
      warn(tr("无法保存图标"));
    } finally {
      write(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !writing) close();
      }}
    >
      <DialogContent className="icon-picker flex flex-col gap-3 p-4 sm:max-w-[560px] max-h-[88dvh] max-sm:!bottom-0 max-sm:!top-auto max-sm:!translate-y-0 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] max-sm:!max-w-full max-sm:rounded-b-none">
        <DialogTitle className="flex gap-2 text-sm items-center">
          <Sparkles className="size-4 text-violet-500" />
          {tr("AI 批量推荐图标")}
        </DialogTitle>
        <div className="flex justify-between gap-2 items-center border-t border-border pt-3">
          <label className="flex items-center gap-2 text-sm">
            <Tick
              checked={skip}
              change={skipExisting}
              disabled={locked}
              label={tr("跳过已有图标")}
            />
            {tr("跳过已有图标")}
          </label>
          <Button
            className="bg-violet-600 hover:bg-violet-500 text-white"
            disabled={locked || !missing.length || selected.length > 500}
            size="sm"
            onClick={generate}
          >
            <Sparkles />
            {tr(busy ? "推荐中…" : "开始推荐")}
          </Button>
        </div>
        <DialogDescription className="text-xs">
          {tr("仅发送勾选页面的标题和摘要，每次请求最多 8 页")} · {ready.length}{" "}
          / {selected.length}
        </DialogDescription>
        <div className="h-0.5 bg-muted">
          <div
            style={{
              width: (100 * ready.length) / (selected.length || 1) + "%",
            }}
            className="h-full bg-violet-500"
          />
        </div>
        {selected.length > 500 && <small>{tr("一次最多选择 500 页")}</small>}
        {error && <small role="alert">{error}</small>}
        <div className="min-h-0 overflow-y-auto divide-y divide-border">
          {!shown.length && (
            <div className="p-4 text-muted-foreground text-sm">
              {tr("没有需要推荐的页面")}
            </div>
          )}
          {shown.map((r) => {
            const result = results.get(r.id);
            return (
              <div
                key={r.id}
                className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_240px] items-center py-2 min-h-11"
                style={{
                  contentVisibility: "auto",
                  containIntrinsicSize: "auto 48px",
                }}
              >
                <label className="min-w-0 flex gap-2 items-center text-sm">
                  <Tick
                    checked={!omit.has(r.id)}
                    disabled={locked}
                    label={r.title || tr("未命名")}
                    change={(v) =>
                      exclude((old) => {
                        const next = new Set(old);
                        if (v) next.delete(r.id);
                        else next.add(r.id);
                        return next;
                      })
                    }
                  />
                  <PageIcon item={r} />
                  <span className="truncate" title={r.title}>
                    {r.title || tr("未命名")}
                  </span>
                </label>
                {result && (
                  <div className={writing ? "pointer-events-none" : ""}>
                    <Candidates
                      items={result.items}
                      value={result.value}
                      select={(value) =>
                        set((old) =>
                          new Map(old).set(r.id, { ...result, value }),
                        )
                      }
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button
            variant="outline"
            size="sm"
            disabled={writing}
            onClick={close}
          >
            {tr("取消")}
          </Button>
          <Button
            size="sm"
            className="bg-violet-600 text-white hover:bg-violet-500"
            disabled={
              locked ||
              ready.length === 0 ||
              selected.length > 500 ||
              !!missing.length
            }
            onClick={save}
          >
            {tr("确认应用")} ({ready.length})
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
