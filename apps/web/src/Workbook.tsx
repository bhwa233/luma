import type { SheetFrame } from "./workbook-entry";
import type { ISheetDefine } from "@visactor/vtable-sheet";
import { useRef, useState, useEffect } from "react";
import { X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { download } from "./download";
import { readWorkbook, writeWorkbook } from "./workbook-file";
import { tr } from "./i18n";
type Book = { name: string; sheets: ISheetDefine[] };
export default function Workbook({
  title,
  data,
  close,
}: {
  title: string;
  data: (string | number)[][];
  close: () => void;
}) {
  const [generation, replace] = useState(0);
  const [ready, setReady] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const instance = useRef<(() => ISheetDefine[]) | null>(null);
  const [book, open] = useState<Book>(() => ({
    name: title + " - " + tr("副本"),
    sheets: [
      {
        sheetKey: "sheet1",
        sheetTitle: "Sheet 1",
        active: true,
        data,
        columnCount: Math.max(20, data[0].length),
        rowCount: Math.max(100, data.length),
      },
    ],
  }));
  const [pending, ask] = useState<Book | "close">();
  const [error, report] = useState("");
  const saved = useRef("");
  const snapshot = () => writeWorkbook(instance.current!());
  function start(frame: HTMLIFrameElement) {
    try {
      const style = getComputedStyle(frame);
      const palette = Object.fromEntries(
        [
          "--ink",
          "--bar",
          "--muted",
          "--line",
          "--paper",
          "--blue",
          "--hover",
          "--scroll-thumb",
        ].map((k) => [k, style.getPropertyValue(k)]),
      );
      const child = frame.contentWindow as SheetFrame;
      instance.current = child.createWorkbook(
        readWorkbook(writeWorkbook(book.sheets)),
        palette,
      );
      setReady(true);
      saved.current = snapshot();
    } catch {
      report(tr("工作簿格式或大小不受支持"));
    }
  }
  useEffect(() => {
    function guard(e: BeforeUnloadEvent) {
      if (!instance.current) return;
      try {
        if (saved.current === snapshot()) return;
      } catch {}
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", guard);
    return () => {
      window.removeEventListener("beforeunload", guard);

      instance.current = null;
    };
  }, []);
  function save() {
    try {
      const text = snapshot();
      download(book.name + ".luma-sheet.json", text);
      saved.current = text;
      report("");
      return true;
    } catch {
      report(tr("工作簿格式或大小不受支持"));
      return false;
    }
  }
  function proceed(next: Book | "close") {
    ask(undefined);
    report("");
    if (next === "close") close();
    else {
      instance.current = null;
      setReady(false);
      replace((n) => n + 1);
      open(next);
    }
  }
  function change(next: Book | "close") {
    if (instance.current) {
      try {
        if (snapshot() === saved.current) return proceed(next);
      } catch {}
      ask(next);
    } else proceed(next);
  }
  async function load(file: File) {
    try {
      if (file.size > 16000000) throw Error();
      const sheets = readWorkbook(await file.text());
      change({ name: file.name.replace(/\.luma-sheet\.json$/i, ""), sheets });
    } catch {
      report(tr("工作簿格式或大小不受支持"));
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) change("close");
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="h-dvh w-screen max-w-none sm:max-w-none grid-rows-[auto_minmax(0,1fr)] gap-0 rounded-none p-0"
      >
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <DialogTitle className="flex-1 truncate min-w-0">
            {book.name}
          </DialogTitle>
          <DialogDescription className="hidden sm:block">
            {tr("本地工作簿 · 不云同步")}
          </DialogDescription>
          <input
            hidden
            type="file"
            ref={input}
            accept=".json"
            aria-label={tr("选择工作簿")}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void load(f);
            }}
          />
          <Button
            size="sm"
            variant="outline"
            aria-label={tr("打开工作簿")}
            onClick={() => input.current?.click()}
          >
            {tr("打开")}
          </Button>
          <Button
            size="sm"
            disabled={!ready}
            aria-label={tr("保存工作簿")}
            onClick={save}
          >
            {tr("保存")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={tr("关闭")}
            onClick={() => change("close")}
          >
            <X />
          </Button>
          {error && (
            <div role="alert" className="w-full text-destructive">
              {error}
            </div>
          )}
        </div>
        <iframe
          key={generation}
          title={tr("电子表格")}
          className="workbook w-full h-full min-h-0 min-w-0 border-0"
          src="/workbook.html"
          onLoad={(e) => start(e.currentTarget)}
        />
        {pending && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) ask(undefined);
            }}
          >
            <DialogContent showCloseButton={false}>
              <DialogTitle>{tr("有未保存的本地更改？")}</DialogTitle>
              <DialogDescription>
                {tr("继续会丢失工作簿中尚未保存的修改。")}
              </DialogDescription>
              <div className="flex gap-2 justify-end flex-wrap">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => ask(undefined)}
                >
                  {tr("取消")}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => proceed(pending)}
                >
                  {tr("放弃更改")}
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    if (save()) proceed(pending);
                    else ask(undefined);
                  }}
                >
                  {tr("保存并继续")}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </DialogContent>
    </Dialog>
  );
}
