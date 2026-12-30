import { clipURL, clipText, type Clip } from "@luma/contracts";

export type GitHubPreview = {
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
export type Preview = {
  title?: string;
  author?: string;
  description?: string;
  duration?: number;
  images?: string[];
  github?: GitHubPreview;
};
const site = (host: string, ...domains: string[]) =>
  domains.some((d) => host === d || host.endsWith("." + d));
function publicUrl(raw: string, base?: URL) {
  try {
    const u = new URL(raw, base);
    const h = u.hostname;
    if (
      u.protocol !== "https:" ||
      u.port ||
      u.username ||
      u.password ||
      u.href.length > 2048 ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) ||
      site(
        h,
        "localhost",
        "internal",
        "local",
        "lan",
        "home",
        "invalid",
        "test",
        "example",
        "bhwa233.com",
        "mp.weixin.qq.com",
        "weixin.qq.com",
        "visitor.passport.weibo.cn",
        "example.org",
        "example.com",
        "example.net",
      ) ||
      /\/(?:logout|unsubscribe|reset-password|oauth|confirm|activate)(?:\/|$)/i.test(
        u.pathname,
      ) ||
      [...u.searchParams.keys()].some((k) =>
        /token|secret|password|auth|sign|session|credential|^(key|code|sig|jwt|ticket|access_key)$/i.test(
          k,
        ),
      )
    )
      return;
    u.hash = "";
    return u;
  } catch {
    return;
  }
}
const str = (s: unknown) => (typeof s === "string" ? s.trim() : "");
const num = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n) && n >= 0
    ? Math.floor(n)
    : undefined;
function picture(raw: unknown, base: URL) {
  const path = str(raw).replace(/^http:\/\//i, "https://");
  return path ? publicUrl(path, base)?.href : undefined;
}
function cleanGitHub(g?: GitHubPreview): GitHubPreview | undefined {
  if (!g) return undefined;
  const repo = str(g.repo).slice(0, 140);
  if (!repo) return undefined;
  const out: GitHubPreview = { kind: g.kind, repo };
  const stars = num(g.stars),
    forks = num(g.forks),
    number = num(g.number);
  if (stars !== undefined) out.stars = stars;
  if (forks !== undefined) out.forks = forks;
  if (number !== undefined && number > 0) out.number = number;
  const language = str(g.language).slice(0, 48);
  if (language) out.language = language;
  const state = str(g.state).toLowerCase().slice(0, 24);
  if (state) out.state = state;
  const tag = str(g.tag).slice(0, 80);
  if (tag) out.tag = tag;
  const readme = str(g.readme).slice(0, 4000);
  if (readme) out.readme = readme;
  return out;
}
function clean(p: Preview, base: URL): Preview {
  const title = str(p.title).slice(0, 240),
    description = str(p.description).slice(0, 4000);
  if (
    /Sina Visitor System|访问验证|安全验证|验证中心|captcha|Just a moment|Access Denied|登录微博/i.test(
      title,
    )
  )
    return {};
  const images = [
    ...new Set(
      (p.images || [])
        .map((i) => picture(i, base))
        .filter((x): x is string => !!x),
    ),
  ].slice(0, 9);
  const github = cleanGitHub(p.github);
  return {
    title,
    author: str(p.author).slice(0, 96),
    description,
    images,
    duration: Math.max(0, Math.floor(Number(p.duration) || 0)),
    ...(github ? { github } : {}),
  };
}
const hasPreview = (p: Preview) =>
  Boolean(p.title || p.author || p.description || p.images?.length || p.github);
async function read(r: Response, max: number) {
  const reader = r.body?.getReader();
  if (!reader) throw Error();
  const d = new TextDecoder();
  let out = "";
  try {
    while (max > 0) {
      const { value, done } = await reader.read();
      if (done) break;
      out += d.decode(value.subarray(0, max), { stream: true });
      max -= value.length;
    }
  } finally {
    await reader.cancel();
  }
  return out + d.decode();
}
async function page(html: string) {
  const fields = new Map<string, string>();
  let title = "";
  await new HTMLRewriter()
    .on("title", {
      text(t) {
        title += t.text;
      },
    })
    .on("meta", {
      element(e) {
        const key = (
          e.getAttribute("property") || e.getAttribute("name")
        )?.toLowerCase();
        const value = e.getAttribute("content");
        if (key && value && !fields.has(key)) fields.set(key, value);
      },
    })
    .transform(new Response(html))
    .text();
  const pick = (...names: string[]) =>
    names.map((n) => fields.get(n)).find(Boolean);
  return {
    title: pick("og:title", "twitter:title") || title,
    author: pick("author", "og:site_name"),
    description: pick("og:description", "twitter:description", "description"),
    images: [pick("og:image:secure_url", "og:image", "twitter:image") || ""],
  };
}
function cleanMarkdown(raw: string) {
  return raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<(?:picture|style|script)[^>]*>[\s\S]*?<\/(?:picture|style|script)>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|h[1-6]|li|tr|blockquote|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/```[a-z0-9_-]*\n?/gi, "")
    .replace(/[*_`~]/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/^[ \t]+/gm, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 4000);
}
const GH_RESERVED = new Set([
  "about",
  "account",
  "apps",
  "blog",
  "codespaces",
  "collections",
  "contact",
  "customer-stories",
  "enterprise",
  "events",
  "explore",
  "features",
  "gist",
  "issues",
  "join",
  "login",
  "logout",
  "marketplace",
  "new",
  "notifications",
  "organizations",
  "orgs",
  "pricing",
  "pulls",
  "readme",
  "search",
  "security",
  "sessions",
  "settings",
  "signup",
  "site",
  "sponsors",
  "stars",
  "team",
  "topics",
  "trending",
  "users",
  "watching",
]);
const GH_SLUG = /^[A-Za-z0-9._-]+$/;
type GitHubRoute =
  | { kind: "repo"; owner: string; repo: string }
  | { kind: "issue"; owner: string; repo: string; number: number }
  | { kind: "pr"; owner: string; repo: string; number: number }
  | { kind: "release"; owner: string; repo: string; tag?: string }
  | { kind: "readme"; owner: string; repo: string; ref: string; file: string };
function parseGitHubRoute(pathname: string): GitHubRoute | undefined {
  const segs = pathname.split("/").filter(Boolean);
  if (segs.length < 2) return;
  const owner = segs[0],
    repo = segs[1].replace(/\.git$/i, "");
  if (
    !GH_SLUG.test(owner) ||
    !GH_SLUG.test(repo) ||
    GH_RESERVED.has(owner.toLowerCase())
  )
    return;
  const rest = segs.slice(2);
  if (rest.length === 0 || rest[0] === "tree")
    return { kind: "repo", owner, repo };
  if (rest[0] === "issues" && /^\d+$/.test(rest[1] ?? ""))
    return { kind: "issue", owner, repo, number: Number(rest[1]) };
  if (rest[0] === "pull" && /^\d+$/.test(rest[1] ?? ""))
    return { kind: "pr", owner, repo, number: Number(rest[1]) };
  if (rest[0] === "releases") {
    if (rest[1] === "tag" && rest[2]) {
      try {
        return {
          kind: "release",
          owner,
          repo,
          tag: decodeURIComponent(rest.slice(2).join("/")),
        };
      } catch {
        return { kind: "release", owner, repo, tag: rest.slice(2).join("/") };
      }
    }
    if (rest.length === 1 || rest[1] === "latest")
      return { kind: "release", owner, repo };
  }
  if (
    rest[0] === "blob" &&
    rest.length >= 3 &&
    /^readme(?:\.[a-z0-9]+)?$/i.test(rest[rest.length - 1])
  )
    return {
      kind: "readme",
      owner,
      repo,
      ref: rest[1],
      file: rest.slice(2).join("/"),
    };
}
function extractGitHubHtmlMeta(html: string) {
  const stars = html.match(/"stargazerCount"\s*:\s*(\d+)/)?.[1];
  const forks = html.match(/"forksCount"\s*:\s*(\d+)/)?.[1];
  const language = html.match(
    /itemprop="programmingLanguage"[^>]*>\s*([^<]+?)\s*</,
  )?.[1];
  let about = "";
  const rawAbout = html.match(
    /"sidebarAboutData"\s*:\s*\{[^}]*?"description"\s*:\s*"((?:[^"\\]|\\.)*)"/,
  )?.[1];
  if (rawAbout) {
    try {
      about = JSON.parse('"' + rawAbout + '"');
    } catch {
      /* ignore malformed */
    }
  }
  const merged = /"merged"\s*:\s*true/.test(html);
  const draft = /"isDraft"\s*:\s*true/.test(html);
  const prerelease = /"isPrerelease"\s*:\s*true/.test(html);
  const state = html
    .match(/"state"\s*:\s*"(OPEN|CLOSED|MERGED)"/i)?.[1]
    ?.toLowerCase();
  return {
    stars: stars !== undefined ? Number(stars) : undefined,
    forks: forks !== undefined ? Number(forks) : undefined,
    language: str(language) || undefined,
    about: str(about) || undefined,
    merged,
    draft,
    prerelease,
    state,
  };
}
function trimGitHubTitle(raw: string, full: string) {
  return str(raw)
    .replace(/\s*·\s*GitHub$/i, "")
    .replace(
      new RegExp(
        "^GitHub\\s*-\\s*" +
          full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
          "\\s*:\\s*",
        "i",
      ),
      "",
    )
    .trim();
}
function trimGitHubDesc(raw: string, full: string) {
  return str(raw)
    .replace(
      new RegExp(
        "\\s*-\\s*" + full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
        "i",
      ),
      "",
    )
    .trim();
}
export async function resolvePreview(
  input: string,
  request: typeof fetch = fetch,
): Promise<Preview> {
  const signal = AbortSignal.timeout(9000);
  const send = (
    url: string,
    accept: string,
    extra: Record<string, string> = {},
  ) =>
    request(url, {
      signal,
      redirect: "manual",
      credentials: "omit",
      headers: {
        Accept: accept,
        "User-Agent": "PocketPreview/1.0 (+https://luma.bhwa233.com)",
        ...extra,
      },
    });
  const getJson = (url: string, extra: Record<string, string> = {}) =>
    send(url, extra.Accept || "application/json", extra);
  const getHtml = (url: string) =>
    send(url, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8");
  async function json(url: string, extra?: Record<string, string>) {
    const r = await getJson(url, extra);
    if (!r.ok) {
      await r.body?.cancel();
      throw Error();
    }
    return JSON.parse(await read(r, 512000));
  }
  const ghJson = (path: string) =>
    json("https://api.github.com" + path, {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    });
  async function fetchReadme(
    owner: string,
    repo: string,
    ref = "HEAD",
    file?: string,
  ) {
    const candidates = file
      ? [file]
      : ["README.md", "readme.md"];
    for (const name of candidates) {
      try {
        const r = await send(
          `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${name}`,
          "text/plain",
        );
        if (!r.ok) {
          await r.body?.cancel();
          continue;
        }
        const text = cleanMarkdown(await read(r, 32768));
        if (text) return text;
      } catch {
        if (signal.aborted) return "";
      }
    }
    return "";
  }
  async function resolveGitHub(route: GitHubRoute, url: URL): Promise<Preview> {
    const full = `${route.owner}/${route.repo}`;
    const ogFallback = (suffix = "") =>
      `https://opengraph.githubassets.com/1/${full}${suffix}`;
    const fallbackHtml = async (
      targetUrl: string,
      maxBytes = 262144,
    ): Promise<{
      meta: Awaited<ReturnType<typeof page>>;
      gh: ReturnType<typeof extractGitHubHtmlMeta>;
      finalUrl: URL;
    } | null> => {
      try {
        let cur: URL | undefined = publicUrl(targetUrl);
        for (let i = 0; cur && i < 3; i++) {
          const r = await getHtml(cur.href);
          if (r.status >= 300 && r.status < 400) {
            const loc = r.headers.get("location");
            await r.body?.cancel();
            cur = loc ? publicUrl(loc, cur) : undefined;
            continue;
          }
          if (!r.ok || !r.headers.get("content-type")?.includes("text/html")) {
            await r.body?.cancel();
            return null;
          }
          const html = await read(r, maxBytes);
          return {
            meta: await page(html),
            gh: extractGitHubHtmlMeta(html),
            finalUrl: cur,
          };
        }
      } catch {
        /* ignore */
      }
      return null;
    };

    if (route.kind === "repo") {
      const [apiRes, readmeRes] = await Promise.allSettled([
        ghJson(`/repos/${full}`),
        fetchReadme(route.owner, route.repo),
      ]);
      const readme = readmeRes.status === "fulfilled" ? readmeRes.value : "";
      if (apiRes.status === "fulfilled" && apiRes.value?.full_name) {
        const d = apiRes.value;
        const repoName = str(d.full_name) || full;
        return clean(
          {
            title: repoName,
            author: d.owner?.login || route.owner,
            description: str(d.description) || readme,
            images: [`https://opengraph.githubassets.com/1/${repoName}`],
            github: {
              kind: "repo",
              repo: repoName,
              stars: d.stargazers_count,
              forks: d.forks_count,
              language: d.language || undefined,
              readme: readme || undefined,
            },
          },
          url,
        );
      }
      const fb = await fallbackHtml("https://github.com/" + full);
      if (fb) {
        const desc =
          fb.gh.about ||
          trimGitHubDesc(fb.meta.description || "", full) ||
          trimGitHubTitle(fb.meta.title || "", full);
        const imgs = fb.meta.images.filter(Boolean);
        return clean(
          {
            title: full,
            author: route.owner,
            description: desc || readme,
            images: imgs.length ? imgs : [ogFallback()],
            github: {
              kind: "repo",
              repo: full,
              stars: fb.gh.stars,
              forks: fb.gh.forks,
              language: fb.gh.language,
              readme: readme || undefined,
            },
          },
          url,
        );
      }
      if (readme)
        return clean(
          {
            title: full,
            author: route.owner,
            description: readme,
            images: [ogFallback()],
            github: { kind: "repo", repo: full, readme },
          },
          url,
        );
      return {};
    }

    if (route.kind === "readme") {
      const [readmeRes, apiRes] = await Promise.allSettled([
        fetchReadme(route.owner, route.repo, route.ref, route.file),
        ghJson(`/repos/${full}`),
      ]);
      const readme = readmeRes.status === "fulfilled" ? readmeRes.value : "";
      const d = apiRes.status === "fulfilled" ? apiRes.value : null;
      const repoName = str(d?.full_name) || full;
      if (readme || d?.full_name)
        return clean(
          {
            title: `${repoName} · ${route.file.split("/").pop() || "README"}`,
            author: d?.owner?.login || route.owner,
            description: readme || str(d?.description),
            images: [`https://opengraph.githubassets.com/1/${repoName}`],
            github: {
              kind: "readme",
              repo: repoName,
              stars: d?.stargazers_count,
              forks: d?.forks_count,
              language: d?.language || undefined,
              readme: readme || undefined,
            },
          },
          url,
        );
      const fb = await fallbackHtml(url.href);
      if (fb) {
        const imgs = fb.meta.images.filter(Boolean);
        return clean(
          {
            title: `${full} · ${route.file.split("/").pop() || "README"}`,
            author: route.owner,
            description: trimGitHubDesc(fb.meta.description || "", full),
            images: imgs.length ? imgs : [ogFallback()],
            github: { kind: "readme", repo: full },
          },
          url,
        );
      }
      return {};
    }

    if (route.kind === "issue" || route.kind === "pr") {
      const isPr = route.kind === "pr";
      try {
        const d = await ghJson(
          `/repos/${full}/${isPr ? "pulls" : "issues"}/${route.number}`,
        );
        if (d?.title) {
          const actualKind: "issue" | "pr" =
            isPr || d.pull_request ? "pr" : "issue";
          const state =
            actualKind === "pr"
              ? d.merged
                ? "merged"
                : d.draft
                  ? "draft"
                  : d.state
              : d.state;
          return clean(
            {
              title: d.title,
              author: d.user?.login ? "@" + d.user.login : route.owner,
              description: cleanMarkdown(str(d.body)),
              images: [
                ogFallback(
                  `/${actualKind === "pr" ? "pull" : "issues"}/${route.number}`,
                ),
              ],
              github: {
                kind: actualKind,
                repo: full,
                number: route.number,
                state,
              },
            },
            url,
          );
        }
      } catch {
        if (signal.aborted) return {};
      }
      const fb = await fallbackHtml(url.href);
      if (fb) {
        const state = isPr
          ? fb.gh.merged
            ? "merged"
            : fb.gh.draft
              ? "draft"
              : fb.gh.state
          : fb.gh.state;
        const imgs = fb.meta.images.filter(Boolean);
        const title = str(fb.meta.title)
          .replace(/\s*·\s*(?:Issue|Pull Request)\s+#\d+.*$/i, "")
          .replace(/\s*·\s*GitHub$/i, "")
          .trim();
        return clean(
          {
            title: title || `${full} #${route.number}`,
            author: route.owner,
            description: cleanMarkdown(str(fb.meta.description)),
            images: imgs.length
              ? imgs
              : [ogFallback(`/${isPr ? "pull" : "issues"}/${route.number}`)],
            github: {
              kind: route.kind,
              repo: full,
              number: route.number,
              state,
            },
          },
          url,
        );
      }
      return {};
    }

    if (route.kind === "release") {
      const tagPath = (t: string) =>
        t.split("/").map(encodeURIComponent).join("/");
      try {
        const endpoint = route.tag
          ? `/repos/${full}/releases/tags/${tagPath(route.tag)}`
          : `/repos/${full}/releases/latest`;
        const d = await ghJson(endpoint);
        if (d?.tag_name || d?.name) {
          const tag = str(d.tag_name) || route.tag || "";
          const state = d.draft
            ? "draft"
            : d.prerelease
              ? "prerelease"
              : "published";
          return clean(
            {
              title: str(d.name) || tag,
              author: d.author?.login ? "@" + d.author.login : route.owner,
              description: cleanMarkdown(str(d.body)),
              images: [
                tag
                  ? ogFallback(`/releases/tag/${tagPath(tag)}`)
                  : ogFallback(),
              ],
              github: {
                kind: "release",
                repo: full,
                tag: tag || undefined,
                state,
              },
            },
            url,
          );
        }
      } catch {
        if (signal.aborted) return {};
      }
      const fb = await fallbackHtml(url.href);
      if (fb) {
        const imgs = fb.meta.images.filter(Boolean);
        const title = str(fb.meta.title)
          .replace(/\s*·\s*GitHub$/i, "")
          .replace(
            new RegExp(
              "\\s*·\\s*" + full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
              "i",
            ),
            "",
          )
          .trim();
        const state = fb.gh.draft
          ? "draft"
          : fb.gh.prerelease
            ? "prerelease"
            : "published";
        const redirectedTag = fb.finalUrl.pathname.match(
          /\/releases\/tag\/(.+)$/,
        )?.[1];
        let tag = route.tag;
        if (!tag && redirectedTag) {
          try {
            tag = decodeURIComponent(redirectedTag);
          } catch {
            tag = redirectedTag;
          }
        }
        return clean(
          {
            title: title || tag || `${full} Releases`,
            author: route.owner,
            description: cleanMarkdown(str(fb.meta.description)),
            images: imgs.length ? imgs : [ogFallback()],
            github: {
              kind: "release",
              repo: full,
              tag,
              state,
            },
          },
          url,
        );
      }
      return {};
    }
    return {};
  }

  let url = publicUrl(input);
  for (let hop = 0; url && hop < 4; hop++) {
    const { hostname: h, pathname: path } = url;
    try {
      const bv = path.match(/\b(BV[0-9a-zA-Z]{10}|av\d+)\b/i)?.[1];
      if (site(h, "bilibili.com") && bv) {
        const { data: d } = await json(
          "https://api.bilibili.com/x/web-interface/view?" +
            (bv.toLowerCase().startsWith("av")
              ? "aid=" + bv.slice(2)
              : "bvid=" + bv),
        );
        if (d?.title)
          return clean(
            {
              title: d.title,
              description: d.desc,
              author: d.owner?.name,
              duration: d.duration,
              images: [d.pic],
            },
            url,
          );
      }
      if (site(h, "youtube.com", "youtu.be", "youtube-nocookie.com")) {
        const id = site(h, "youtu.be")
          ? path.split("/")[1]
          : url.searchParams.get("v") ||
            path.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1];
        if (id && /^[\w-]{11}$/.test(id)) {
          const d = await json(
            "https://www.youtube.com/oembed?format=json&url=" +
              encodeURIComponent("https://www.youtube.com/watch?v=" + id),
          );
          if (d.title)
            return clean(
              {
                title: d.title,
                author: d.author_name,
                images: [d.thumbnail_url],
              },
              url,
            );
        }
      }
      const status = path.match(/\/status(?:es)?\/(\d{5,22})\b/)?.[1];
      if (site(h, "x.com", "twitter.com") && status) {
        const { tweet: t } = await json(
          "https://api.fxtwitter.com/status/" + status,
        );
        if (t?.author && !t.possibly_sensitive)
          return clean(
            {
              author: t.author.name + " @" + t.author.screen_name,
              description: t.text,
              images: t.media?.all?.map(
                (m: { type: string; url: string; thumbnail_url: string }) =>
                  m.type === "photo" ? m.url : m.thumbnail_url,
              ),
            },
            url,
          );
        return {};
      }
      const post = path.match(/^\/(?:detail|status|\d+)\/([a-zA-Z0-9]+)/)?.[1];
      if (site(h, "weibo.cn", "weibo.com") && post) {
        const desktop = await json(
          "https://weibo.com/ajax/statuses/show?id=" + post,
        ).catch(() => null);
        const d = desktop?.user
          ? desktop
          : (await json("https://m.weibo.cn/statuses/show?id=" + post)).data;
        if (d?.user)
          return clean(
            {
              author: d.user.screen_name,
              description: d.text_raw || str(d.text).replace(/<[^>]+>/g, ""),
              images:
                d.pics?.map((p: { url: string }) => p.url) ??
                d.pic_ids?.map((id: string) => d.pic_infos?.[id]?.large?.url),
            },
            url,
          );
      }
      if (h === "github.com") {
        const gh = parseGitHubRoute(path);
        if (gh) {
          const preview = await resolveGitHub(gh, url);
          if (hasPreview(preview)) return preview;
          return {};
        }
      }
    } catch {
      if (signal.aborted) return {};
    }
    const res = await getHtml(url.href);
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      url = loc ? publicUrl(loc, url) : undefined;
      continue;
    }
    if (!res.ok || !res.headers.get("content-type")?.includes("text/html")) {
      await res.body?.cancel();
      return {};
    }
    return clean(await page(await read(res, 196608)), url);
  }
  return {};
}
export async function clipPreview(item: Clip, space: string, refresh: boolean) {
  const link = clipURL(clipText(item.doc));
  if (!link || !publicUrl(link) || item.collection.trashed) return {};
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([space, item.id, link])),
  );
  const key =
    "https://luma.bhwa233.com/internal/clip-v2/" +
    Array.from(new Uint8Array(digest), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  const cache = await caches.open("collection-previews");
  const cached = await cache.match(key).catch(() => undefined);
  const cachedData = cached
    ? await cached
        .json<Preview>()
        .catch((): Preview => ({}))
    : undefined;
  const cachedOk = cachedData ? hasPreview(cachedData) : false;
  if (
    cached &&
    cachedData &&
    (!refresh ||
      (cachedOk &&
        Date.now() - Number(cached.headers.get("x-saved")) < 30000))
  )
    return cachedData;
  const result = await resolvePreview(link).catch((): Preview => ({}));
  const ok = hasPreview(result);
  if (!ok && cachedOk && cachedData) return cachedData;
  await cache
    .put(
      key,
      Response.json(result, {
        headers: {
          "Cache-Control": "max-age=" + (ok ? 86400 : 300),
          "x-saved": String(Date.now()),
        },
      }),
    )
    .catch(() => {});
  return result;
}
