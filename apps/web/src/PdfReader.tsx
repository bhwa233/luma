/// <reference types="vite/client" />
import { useState, useEffect, useRef } from "react";
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { tr } from "./i18n";

GlobalWorkerOptions.workerSrc = workerUrl;
export async function readPdf(file: File) {
  const task = getDocument({
    data: await file.arrayBuffer(),
  });
  try {
    const pdf = await task.promise;
    let text = "";
    for (
      let n = 1;
      n <= Math.min(25, pdf.numPages) && text.length < 16000;
      n++
    ) {
      const data = await (await pdf.getPage(n)).getTextContent();
      text +=
        data.items.map((part) => ("str" in part ? part.str : "")).join(" ") +
        "\n";
    }
    return text;
  } finally {
    await task.destroy();
  }
}
export default function PdfReader({
  url,
  thumb = false,
}: {
  url: string;
  thumb?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, set] = useState<PDFDocumentProxy>(),
    [page, go] = useState(1),
    [scale, zoom] = useState(1),
    [query, search] = useState(""),
    [msg, warn] = useState("");
  const request = useRef(0);
  useEffect(() => {
    const task = getDocument({ url });
    let live = true;
    task.promise
      .then((p) => {
        if (live) set(p);
      })
      .catch(() => {
        if (live) warn(tr("预览失败"));
      });
    return () => {
      live = false;
      request.current++;
      void task.destroy();
    };
  }, [url]);
  useEffect(() => {
    if (!pdf) return;
    let live = true,
      cancel = () => {};
    pdf
      .getPage(page)
      .then((p) => {
        const el = canvas.current;
        if (!el || !live) return;
        const { width, height } = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({
          scale: Math.min(
            thumb ? 72 / width : scale,
            4096 / Math.max(width, height),
          ),
        });
        el.width = viewport.width;
        el.height = viewport.height;
        const task = p.render({ canvas: el, viewport });
        cancel = () => task.cancel();
        return task.promise;
      })
      .catch(() => {
        if (live) warn(tr("预览失败"));
      });
    return () => {
      live = false;
      cancel();
    };
  }, [pdf, page, scale, thumb]);
  async function find() {
    if (!pdf || !query.trim()) return;
    const id = ++request.current;
    warn(tr("搜索中"));
    try {
      for (let i = 0; i < pdf.numPages; i++) {
        const n = ((page + i) % pdf.numPages) + 1;
        const text = await (await pdf.getPage(n)).getTextContent();
        if (id !== request.current) return;
        if (
          text.items
            .map((t) => ("str" in t ? t.str : ""))
            .join("")
            .toLowerCase()
            .includes(query.trim().toLowerCase())
        ) {
          go(n);
          warn("");
          return;
        }
      }
      warn(tr("没有匹配结果"));
    } catch {
      if (id === request.current) warn(tr("预览失败"));
    }
  }
  if (thumb)
    return <canvas className="w-10 max-h-12 object-contain" ref={canvas} />;
  return (
    <div className="pdf-desk grid gap-2 min-w-0">
      <div className="flex items-center justify-center gap-2 flex-wrap">
        <Button
          size="xs"
          variant="outline"
          disabled={page === 1}
          onClick={() => go(page - 1)}
        >
          ‹
        </Button>
        <span data-testid="pdf-page">
          {page} / {pdf?.numPages ?? "…"}
        </span>
        <Button
          size="xs"
          variant="outline"
          disabled={!pdf || page >= pdf.numPages}
          onClick={() => go(page + 1)}
        >
          ›
        </Button>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => zoom(Math.max(0.5, scale - 0.25))}
        >
          −
        </Button>
        {scale * 100}%
        <Button
          size="xs"
          variant="ghost"
          onClick={() => zoom(Math.min(4, scale + 0.25))}
        >
          +
        </Button>
        <Input
          className="w-36"
          placeholder={tr("搜索 PDF")}
          value={query}
          onChange={(e) => {
            request.current++;
            search(e.target.value);
            warn("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void find();
          }}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!pdf || !query.trim()}
          onClick={find}
        >
          {tr("查找下一个")}
        </Button>
        {msg}
      </div>
      <div className="overflow-auto max-h-[65vh] bg-muted">
        <canvas className="mx-auto max-w-none" ref={canvas} />
      </div>
    </div>
  );
}
