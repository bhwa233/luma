import { useState, useEffect } from "react";
import {
  BookOpen,
  Copy,
  ExternalLink,
  GitFork,
  RefreshCw,
  Star,
} from "lucide-react";
import { Button } from "./ui/button";

export type GitHubCard = {
  kind: "repo" | "issue" | "pr" | "release" | "readme";
  repo: string;
  stars?: number;
  forks?: number;
  language?: string;
  number?: number;
  state?: string;
  tag?: string;
  readme?: string;
};
type Card = {
  title?: string;
  author?: string;
  description?: string;
  duration?: number;
  images?: string[];
  github?: GitHubCard;
};
const LANG_COLOR: Record<string, string> = {
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
  Kotlin: "#a97bff",
  Python: "#3572a5",
  Rust: "#dea584",
  Go: "#00add8",
  Java: "#b07219",
  Swift: "#f05138",
  "C++": "#f34b7d",
  C: "#555555",
  "C#": "#178600",
  Ruby: "#701516",
  PHP: "#4f5d95",
  Dart: "#00b4ab",
  Shell: "#89e051",
  HTML: "#e34c26",
  CSS: "#563d7c",
  Vue: "#41b883",
};
function formatCount(n: number) {
  if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return String(n);
}
function stateLabel(state?: string) {
  switch (state) {
    case "open":
      return "Open";
    case "merged":
      return "Merged";
    case "closed":
      return "Closed";
    case "draft":
      return "Draft";
    case "prerelease":
      return "Pre-release";
    case "published":
      return "Release";
    default:
      return "";
  }
}
export function CollectionPreview({
  id,
  url,
  title,
  body,
  onCopy,
}: {
  id: string;
  url: string;
  title: string;
  body: string;
  onCopy?: () => void;
}) {
  const [card, set] = useState<Card>({}),
    [attempt, retry] = useState(0),
    [loading, start] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const wait = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, ms);
        controller.signal.addEventListener(
          "abort",
          () => {
            clearTimeout(t);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        );
      });
    (async () => {
      try {
        start(true);
        await wait(200);
        const delays = attempt === 0 ? [0, 700, 1500, 3000] : [0];
        for (let i = 0; i < delays.length; i++) {
          if (delays[i]) await wait(delays[i]);
          const res = await fetch("/api/collection-preview", {
            method: "POST",
            headers: { "X-Luma": "1", "Content-Type": "application/json" },
            body: JSON.stringify({ id, refresh: attempt > 0 }),
            signal: controller.signal,
          });
          if (res.status === 404 && i < delays.length - 1) continue;
          if (res.ok) {
            const next = await res.json<Card>();
            if (!controller.signal.aborted) set(next);
          }
          break;
        }
      } catch {
        /* 原文始终可用 */
      } finally {
        if (!controller.signal.aborted) start(false);
      }
    })();
    return () => {
      controller.abort();
    };
  }, [id, attempt]);
  const d = card.duration || 0;
  const photos = card.images?.slice(0, 4) || [];
  const gh = card.github;
  const visible =
    photos.length || card.author || card.title || card.description || gh;

  if (gh) {
    const kindBadge =
      gh.kind === "issue" && gh.number
        ? `Issue #${gh.number}`
        : gh.kind === "pr" && gh.number
          ? `PR #${gh.number}`
          : gh.kind === "release"
            ? gh.tag
              ? `Release ${gh.tag}`
              : "Release"
            : gh.kind === "readme"
              ? "README"
              : "GitHub";
    const status = stateLabel(gh.state);
    const repoSpaced = gh.repo.replace("/", " / ");
    const heading =
      gh.kind === "repo" ? repoSpaced : card.title || repoSpaced;
    const cover = photos[0];
    const hasStats =
      gh.stars !== undefined || gh.forks !== undefined || Boolean(gh.language);
    const openLabel =
      gh.kind === "repo"
        ? "打开仓库"
        : gh.kind === "issue"
          ? "打开 Issue"
          : gh.kind === "pr"
            ? "打开 PR"
            : gh.kind === "release"
              ? "打开 Release"
              : "打开原文";
    return (
      <section className="collect-rich collect-github">
        <div className="collect-gh-head">
          <div className="collect-gh-badges">
            <span className="collect-gh-kind">{kindBadge}</span>
            {status && (
              <span className="collect-gh-state" data-state={gh.state}>
                {status}
              </span>
            )}
            {gh.kind !== "repo" && (
              <span className="collect-gh-repo">{repoSpaced}</span>
            )}
          </div>
          <Button
            size="sm"
            variant="ghost"
            disabled={loading}
            onClick={() => retry(attempt + 1)}
          >
            <RefreshCw size={14} />
            {loading ? "加载预览" : "刷新预览"}
          </Button>
        </div>
        <strong className="collect-gh-title">{heading}</strong>
        {card.author && gh.kind !== "repo" && gh.kind !== "readme" && (
          <small>{card.author}</small>
        )}
        {card.description && card.description !== body && (
          <p className="collect-gh-desc">{card.description}</p>
        )}
        {cover && (
          <a
            className="collect-gh-cover"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="打开 GitHub 预览"
          >
            <img
              src={cover}
              alt=""
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={(e) => (e.currentTarget.style.display = "none")}
            />
          </a>
        )}
        {hasStats && (
          <div className="collect-gh-stats">
            {gh.stars !== undefined && (
              <span>
                <Star size={14} />
                {formatCount(gh.stars)}
              </span>
            )}
            {gh.forks !== undefined && (
              <span>
                <GitFork size={14} />
                {formatCount(gh.forks)}
              </span>
            )}
            {gh.language && (
              <span>
                <i
                  className="collect-gh-dot"
                  style={{
                    background: LANG_COLOR[gh.language] ?? "var(--brand)",
                  }}
                />
                {gh.language}
              </span>
            )}
          </div>
        )}
        {gh.readme && gh.kind !== "readme" && gh.readme !== card.description && (
          <details className="collect-gh-readme">
            <summary>
              <BookOpen size={14} />
              README 预览
            </summary>
            <p>{gh.readme}</p>
          </details>
        )}
        <div className="collect-gh-actions">
          {onCopy && (
            <Button size="sm" variant="ghost" onClick={onCopy}>
              <Copy size={14} />
              复制链接
            </Button>
          )}
          <a href={url} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} />
            {openLabel}
          </a>
        </div>
      </section>
    );
  }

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
