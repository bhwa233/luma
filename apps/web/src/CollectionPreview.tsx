import { useState, useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "./ui/button";

type Card = {
  title?: string;
  author?: string;
  description?: string;
  duration?: number;
  images?: string[];
};
export function CollectionPreview({
  id,
  url,
  title,
  body,
}: {
  id: string;
  url: string;
  title: string;
  body: string;
}) {
  const [card, set] = useState<Card>({}),
    [attempt, retry] = useState(0),
    [loading, start] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        start(true);
        const res = await fetch("/api/collection-preview", {
          method: "POST",
          headers: { "X-Luma": "1", "Content-Type": "application/json" },
          body: JSON.stringify({ id, refresh: attempt > 0 }),
          signal: controller.signal,
        });
        if (res.ok) {
          const next = await res.json<Card>();
          if (!controller.signal.aborted) set(next);
        }
      } catch {
        /* 原文始终可用 */
      } finally {
        if (!controller.signal.aborted) start(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [id, attempt]);
  const d = card.duration || 0;
  const photos = card.images?.slice(0, 4) || [];
  const visible =
    photos.length || card.author || card.title || card.description;
  return (
    <section className="collect-rich">
      {photos.length > 0 && (
        <a
          className="collect-covers"
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label="打开原文预览"
        >
          {photos.map((p) => (
            <img
              key={p}
              src={p}
              alt=""
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={(e) => (e.currentTarget.style.display = "none")}
            />
          ))}
          {d > 0 && (
            <span>
              {Math.floor(d / 60)}:{String(d % 60).padStart(2, "0")}
            </span>
          )}
        </a>
      )}
      <div>
        <strong>{card.title !== title ? card.title : ""}</strong>
        <Button
          size="sm"
          variant="ghost"
          disabled={loading}
          onClick={() => retry(attempt + 1)}
        >
          <RefreshCw size={14} />
          {loading ? "加载预览" : visible ? "刷新预览" : "重试预览"}
        </Button>
      </div>
      {card.author && <small>{card.author}</small>}
      {card.description && card.description !== body && (
        <p>{card.description}</p>
      )}
    </section>
  );
}
