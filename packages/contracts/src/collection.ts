import { z } from "zod";
import type { Resource, Block } from "./index";

export const collectionSchema = z.strictObject({
  capturedAt: z.string().datetime(),
  source: z.enum(["Pocket", "Luma"]),
  folder: z.string().trim().max(80),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
  original: z.string().max(100000).optional(),
  memo: z.string().max(5000),
  starred: z.boolean(),
  archived: z.boolean(),
  trashed: z.boolean(),
});
export type CollectionMeta = z.infer<typeof collectionSchema>;
export type Clip = Extract<Resource, { kind: "note" }> & {
  collection: CollectionMeta;
};
export function isClip(item: Resource): item is Clip {
  return item.kind === "note" && !!item.collection;
}
export function clipText(doc: Block): string {
  if (doc.text) return doc.text;
  return (doc.content ?? []).map(clipText).join(doc.type === "doc" ? "\n" : "");
}

export function clipLinks(text: string) {
  const links = new Set<string>();
  const body = text
    .replace(/https?:\/\/[^\s<>"“”‘’「」《》，。！？；、]+/giu, (token) => {
      let raw = token.replace(/[.,!;:…]+$/u, "");
      for (const [open, close] of [
        ["(", ")"],
        ["[", "]"],
        ["（", "）"],
      ]) {
        let extra = raw.split(close).length - raw.split(open).length;
        let end = raw.length;
        while (extra-- > 0 && raw[end - 1] === close) end--;
        raw = raw.slice(0, end);
      }
      try {
        const url = new URL(raw);
        if (!url.hostname || url.username || url.password) return token;
        links.add(raw);
        return token.slice(raw.length);
      } catch {
        return token;
      }
    })
    .replace(/^[ ，。；、,.;]+$/gm, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { body, links: [...links] };
}
export function clipURL(text: string): string | undefined {
  return clipLinks(text).links[0];
}

export function clipSite(value: string) {
  const host = new URL(value).hostname.toLowerCase();
  const matches = (...domains: string[]) =>
    domains.some((d) => host === d || host.endsWith("." + d));
  if (matches("x.com","twitter.com")) return "X";
  if (matches("youtube.com","youtu.be","youtube-nocookie.com")) return "YouTube";
  if (matches("weibo.com", "weibo.cn", "t.cn")) return "微博";
  if (matches("xiaohongshu.com", "xhslink.com")) return "小红书";
  if (matches("zhihu.com")) return "知乎";
  if (matches("bilibili.com", "b23.tv")) return "哔哩哔哩";
  if (matches("github.com")) return "GitHub";
  if (matches("mp.weixin.qq.com")) return "微信";
  return host;
}
export function cleanClipLink(raw: string) {
  const hash = raw.indexOf("#"),
    head = hash < 0 ? raw : raw.slice(0, hash),
    i = head.indexOf("?");
  if (i < 0) return raw;
  const fields = head.slice(i + 1).split("&");
  if (fields.some((x) => /^(x-amz-|x-goog-|signature=|sig=|token=)/i.test(x)))
    return raw;
  const kept = fields.filter(
    (x) => !/^(utm_[^=]+|gclid|fbclid|msclkid)=/i.test(x),
  );
  return (
    head.slice(0, i) +
    (kept.length ? "?" + kept.join("&") : "") +
    raw.slice(head.length)
  );
}
export function clipCodes(text: string, links: string[]) {
  const sites = links.map(clipSite);
  return [
    sites.includes("哔哩哔哩") && text.match(/\bBV[A-Za-z0-9]{10}\b/)?.[0],
    sites.includes("小红书") &&
      text.match(/[￥¥$€]([a-zA-Z0-9_-]{6,32})[￥¥$€]/)?.[0],
    links
      .find((x) => clipSite(x) === "GitHub")
      ?.match(/github\.com\/([\w.-]+\/[\w.-]+)/i)?.[1],
  ].filter((s): s is string => !!s);
}
export function editedClipDoc(
  doc: Block,
  text: string,
  make: (line: string) => Block,
): Block {
  if (text === clipText(doc).trim()) return doc;
  const kept = (doc.content ?? []).filter(
    (b) => b.type === "resourceEmbed" || b.attrs?.asset,
  );
  if (
    (doc.content ?? []).some(
      (b) =>
        !kept.includes(b) &&
        (b.type !== "paragraph" ||
          b.content?.some((c) => c.type !== "text" || c.marks?.length)),
    )
  )
    throw Error("该条目含富文本，请保留正文格式");
  if (!text.trim() && !kept.length) throw Error("请填写内容或选择图片");
  if (text.length > 100000) throw Error("收集内容过长");
  return { ...doc, content: [...text.split("\n").map(make), ...kept] };
}
