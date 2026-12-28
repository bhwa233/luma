import { useEffect, useRef, useState } from "react";
import { type Resource } from "@luma/contracts";
import { Sparkles, Upload, X } from "lucide-react";
import { materialize, recommend, type Choice } from "./iconLibrary";
import { IconGrid, Candidates, remember } from "./IconGrid";

import { tr } from "./i18n";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Popover, PopoverContent } from "./ui/popover";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { PageIcon, iconOf } from "./PageIcon";
async function thumbnail(file: Blob) {
  if (
    !/^image\/(png|jpeg|gif|webp|avif)$/i.test(file.type) ||
    file.size > 5 * 1024 * 1024
  )
    throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const scale = 96 / Math.max(bitmap.width, bitmap.height);
    const w = bitmap.width * scale,
      h = bitmap.height * scale;
    canvas
      .getContext("2d")!
      .drawImage(bitmap, (96 - w) / 2, (96 - h) / 2, w, h);
    const url = canvas.toDataURL("image/webp", 0.87);
    if (url.length > 24576) throw Error();
    return url;
  } finally {
    bitmap.close();
  }
}
async function loadLink(link: string, signal: AbortSignal) {
  const url = new URL(link);
  if (url.protocol !== "https:" || url.username || url.password) throw Error();
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
  });
  if (!response.ok || !response.body) throw Error();
  const reader = response.body.getReader(),
    parts: BlobPart[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 5 * 1024 * 1024) {
      await reader.cancel();
      throw Error();
    }
    parts.push(value.slice().buffer);
  }
  return new Blob(parts, {
    type: response.headers.get("content-type")?.split(";")[0],
  });
}
export default function IconPicker({
  item,
  anchor,
  close,
  apply,
}: {
  item: Resource;
  anchor: HTMLElement;
  close: () => void;
  apply: (v: string) => void;
}) {
  const [mobile, setMobile] = useState(innerWidth <= 760);
  const [tab, switchTab] = useState("Emoji");
  const [query, search] = useState("");
  const [link, setLink] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [candidates, suggest] = useState<Choice[]>([]);
  const [chosen, select] = useState<Choice>();
  const job = useRef<AbortController>();
  const upload = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const resize = () => setMobile(innerWidth <= 760);
    window.addEventListener("resize", resize);
    return () => {
      job.current?.abort();
      job.current = undefined;
      window.removeEventListener("resize", resize);
    };
  }, []);
  function reset() {
    job.current?.abort();
    job.current = undefined;
    wait(false);
    warn("");
    suggest([]);
    select(undefined);
  }
  async function choose(item: Choice) {
    reset();
    const controller = (job.current = new AbortController());
    wait(true);
    try {
      const value = await materialize(item);
      if (controller.signal.aborted) return;
      if (value && !item.value.startsWith("data:"))
        remember({ value, label: item.label });
      apply(value);
    } catch {
      if (!controller.signal.aborted) warn(tr("无法保存图标"));
    } finally {
      if (job.current === controller) wait(false);
    }
  }
  const grid = tab !== "上传" && tab !== "链接";
  async function run(file?: File) {
    reset();
    const controller = (job.current = new AbortController());
    const { signal } = controller;
    wait(true);
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      if (grid) {
        const [picks] = await recommend([item], signal);
        if (!signal.aborted) {
          suggest(picks);
          select(picks[0]);
        }
      } else {
        const data = await thumbnail(file ?? (await loadLink(link, signal)));
        if (!signal.aborted) select({ value: data, label: tr("上传图标") });
      }
    } catch {
      if (!signal.aborted)
        warn(
          tr(
            grid
              ? "AI 推荐失败，请检查登录或模型设置后重试"
              : file
                ? "请使用 5 MB 以内的图片"
                : "无法加载图片，请检查 HTTPS 链接或改用上传",
          ),
        );
    } finally {
      clearTimeout(timeout);
      if (job.current === controller) {
        wait(false);
        if (signal.aborted) warn(tr("请求已取消或超时"));
      }
    }
  }
  const confirmation = chosen && (
    <div className="flex gap-2 items-center">
      {!grid && <PageIcon value={chosen.value} size={48} />}
      <Button
        size="sm"
        className="ml-auto bg-violet-600 text-white hover:bg-violet-500"
        disabled={busy}
        onClick={() => choose(chosen)}
      >
        {tr("确认应用")}
      </Button>
    </div>
  );
  const body = (
    <div className="icon-picker grid min-w-0 gap-2.5">
      <div className="flex items-center justify-between">
        <Tabs
          value={tab}
          className="min-w-0 flex-1"
          onValueChange={(v) => {
            reset();
            search("");
            switchTab(String(v));
          }}
        >
          <TabsList className="w-full">
            {["Emoji", "图标", "品牌", "我的", "上传", "链接"].map((v) => (
              <TabsTrigger className="px-1.5 text-xs" key={v} value={v}>
                {tr(v)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr("关闭")}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {grid ? (
        <>
          <Input
            placeholder={tr("搜索图标或输入 Emoji")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="grid gap-1 rounded-lg border border-border bg-muted/40 p-2">
            <div className="flex items-center justify-between">
              <Button
                size="sm"
                variant="ghost"
                className="text-violet-600 dark:text-violet-300"
                disabled={busy}
                onClick={() => run()}
              >
                <Sparkles />
                {tr(busy ? "推荐中…" : "AI 推荐")}
              </Button>
              {confirmation}
            </div>
            {candidates.length ? (
              <Candidates items={candidates} value={chosen} select={select} />
            ) : (
              <small className="text-muted-foreground">
                {tr("点击后将标题和当前页摘要发送给 AI")}
              </small>
            )}
          </div>
          {error && <small role="alert">{error}</small>}
          <IconGrid
            key={tab}
            tab={tab}
            query={query}
            initial={iconOf(item)}
            choose={choose}
            disabled={busy}
            remove={() => apply("")}
          />
        </>
      ) : (
        <>
          {tab === "上传" ? (
            <>
              <input
                hidden
                type="file"
                ref={upload}
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                aria-label={tr("上传图标")}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void run(file);
                  e.target.value = "";
                }}
              />
              <Button
                variant="outline"
                className="h-24 border-dashed flex-col"
                onClick={() => upload.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.dataTransfer.files[0])
                    void run(e.dataTransfer.files[0]);
                }}
              >
                <Upload />
                {tr("上传图标")} · ≤ 5 MB
              </Button>
            </>
          ) : (
            <div className="flex gap-2">
              <Input
                placeholder="https://"
                value={link}
                onChange={(e) => {
                  reset();
                  setLink(e.target.value);
                }}
              />
              <Button disabled={busy || !link} onClick={() => run()}>
                {tr("加载")}
              </Button>
            </div>
          )}
          {busy && <small>{tr("加载中…")}</small>}
          {error && <small role="alert">{error}</small>}
          {confirmation}
        </>
      )}
    </div>
  );
  return mobile ? (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="!top-auto !bottom-0 !translate-y-0 !max-w-full rounded-b-none max-h-[90dvh] overflow-y-auto pb-[max(16px,env(safe-area-inset-bottom))]"
      >
        <DialogTitle className="sr-only">{tr("页面图标")}</DialogTitle>
        {body}
      </DialogContent>
    </Dialog>
  ) : (
    <Popover
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <PopoverContent
        anchor={anchor}
        align="start"
        aria-label={tr("页面图标")}
        className="w-[392px] max-w-[95vw] max-h-[min(90dvh,var(--available-height))] overflow-auto"
      >
        {body}
      </PopoverContent>
    </Popover>
  );
}
