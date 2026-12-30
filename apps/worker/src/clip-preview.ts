import { clipURL, clipText, type Clip } from "@luma/contracts";

type Preview = {
  title?: string;
  author?: string;
  description?: string;
  duration?: number;
  images?: string[];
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
function picture(raw: unknown, base: URL) {
  const path = str(raw).replace(/^http:\/\//i, "https://");
  return path ? publicUrl(path, base)?.href : undefined;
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
  return {
    title,
    author: str(p.author).slice(0, 96),
    description,
    images,
    duration: Math.max(0, Math.floor(Number(p.duration) || 0)),
  };
}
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
export async function resolvePreview(
  input: string,
  request: typeof fetch = fetch,
): Promise<Preview> {
  const signal = AbortSignal.timeout(7000);
  const get = (url: string) =>
    request(url, {
      signal,
      redirect: "manual",
      credentials: "omit",
      headers: {
        Accept: "application/json,text/html;q=0.9",
        "User-Agent": "PocketPreview/1.0 (+https://luma.bhwa233.com)",
      },
    });
  async function json(url: string) {
    const r = await get(url);
    if (!r.ok) {
      await r.body?.cancel();
      throw Error();
    }
    return JSON.parse(await read(r, 512000));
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
    } catch {
      if (signal.aborted) return {};
    }
    const res = await get(url.href);
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      url = loc ? publicUrl(loc, url) : undefined;
      continue;
    }
    if (!res.ok || !res.headers.get("content-type")?.includes("text/html"))
      return {};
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
    "https://luma.bhwa233.com/internal/clip-v1/" +
    Array.from(new Uint8Array(digest), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  const cache = await caches.open("collection-previews");
  const cached = await cache.match(key).catch(() => undefined);
  if (
    cached &&
    (!refresh || Date.now() - Number(cached.headers.get("x-saved")) < 30000)
  )
    return cached.json() as Promise<Preview>;
  const result = await resolvePreview(link).catch((): Preview => ({}));
  const ok =
    result.title ||
    result.author ||
    result.description ||
    result.images?.length;
  if (!ok && cached) return cached.json() as Promise<Preview>;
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
