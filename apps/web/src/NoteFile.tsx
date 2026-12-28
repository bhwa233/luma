import { useRef } from "react";
import {
  Clapperboard,
  Download,
  Eye,
  FileArchive,
  FileText,
  Headphones,
} from "lucide-react";
import type { urlOf } from "./asset-url";
import { tr } from "./i18n";
import { Button, buttonVariants } from "./ui/button";

function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1048576).toFixed(1) + " MB";
}

export function NoteFile({
  file,
  title,
  preview,
}: {
  file: ReturnType<typeof urlOf>;
  title: string;
  preview?: () => void;
}) {
  const player = useRef<HTMLMediaElement | null>(null);
  const name = title || file.name;
  const video = file.type.startsWith("video/");
  const audio = file.type.startsWith("audio/");
  const pdf = file.type === "application/pdf";
  const archive = /\.(zip|rar|7z|tar|gz)$/i.test(name);
  const suffix = name.match(/\.([a-z0-9]{1,10})$/i)?.[1].toUpperCase();
  const kind = pdf ? "PDF" : (suffix ?? file.type.split("/")[1]);
  function open() {
    player.current?.pause();
    preview?.();
  }
  const info = (
    <>
      {video ? (
        <Clapperboard className="size-5 shrink-0 text-violet-500" />
      ) : audio ? (
        <Headphones className="size-5 shrink-0 text-blue-500" />
      ) : pdf ? (
        <span className="rounded bg-red-500/10 px-1 py-2 text-[10px] font-semibold text-red-500">
          PDF
        </span>
      ) : archive ? (
        <FileArchive className="size-5 shrink-0 text-amber-500" />
      ) : (
        <FileText className="size-5 shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 text-left">
        <span className="block truncate font-medium">{name}</span>
        <span className="block text-xs text-muted-foreground">
          {fileSize(file.bytes)}
          {kind && kind !== "octet-stream" && " · " + kind}
        </span>
      </span>
    </>
  );
  const action = buttonVariants({ variant: "ghost", size: "sm" });
  return (
    <span className="note-file block min-w-0 overflow-hidden rounded-lg bg-muted/40">
      {video && (
        <video
          ref={(el) => {
            player.current = el;
          }}
          className="block max-h-[75vh] w-full bg-black"
          controls
          playsInline
          preload="metadata"
          src={file.url}
          aria-label={name}
        />
      )}
      {audio && (
        <audio
          ref={(el) => {
            player.current = el;
          }}
          className="block w-full"
          controls
          preload="metadata"
          src={file.url}
          aria-label={name}
        />
      )}
      {preview ? (
        <span className="note-file-row">
          <Button
            type="button"
            variant="plain"
            className="flex min-w-0 flex-1 items-center gap-2 rounded"
            title={name}
            onClick={open}
          >
            {info}
          </Button>
          <span className="note-file-actions flex gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={open}>
              <Eye />
              {tr("预览")}
            </Button>
            <a className={action} href={file.url} download={name}>
              <Download />
              {tr("下载")}
            </a>
          </span>
        </span>
      ) : (
        <a
          className="note-file-row hover:bg-muted"
          title={name}
          href={file.url}
          download={name}
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">{info}</span>
          <span className={action}>
            <Download />
            {tr("下载")}
          </span>
        </a>
      )}
    </span>
  );
}
