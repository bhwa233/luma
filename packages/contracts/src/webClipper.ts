import { z } from "zod";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { Block, Resource } from "./index";
import { HOME_BOARD_ID } from "./homeId";
import { isMapId } from "./noteMap";
import {
  applyNoteDefaults,
  withNoteMetadata,
  noteTagIds,
  canonicalTag,
  type NoteLibrary,
} from "./noteLibrary";

export const CLIPPER_TTL = 7 * 86400000;
export const CLIPPER_OPERATIONS = [
  "list_clip_targets",
  "clip_web_page",
] as const;
export function clipperOperation(name: string) {
  return (CLIPPER_OPERATIONS as readonly string[]).includes(name);
}

const resourceId = z
  .string()
  .regex(/^[\w-]{1,160}$/)
  .refine((v) => !["__proto__", "constructor", "prototype"].includes(v));
const revision = z.number().int().nonnegative();
const tracking =
  /^(utm_.*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref_src)$/i;
export function normalizeClipUrl(raw: string): string {
  const url = new URL(raw);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("Invalid clip URL");
  url.hash = "";
  for (const key of [...url.searchParams.keys()])
    if (tracking.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.href;
}
const clipUrl = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine((v) => {
    try {
      return normalizeClipUrl(v).length <= 4096;
    } catch {
      return false;
    }
  });
const safeText = (s: string) =>
  s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").trim();
export const clipTextHash = (text: string) =>
  bytesToHex(
    sha256(new TextEncoder().encode(safeText(text).replace(/\r\n?/g, "\n"))),
  );
export const webClipTarget = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("inbox") }),
  z.strictObject({
    kind: z.literal("folder"),
    id: resourceId,
    expectedRevision: revision,
  }),
  z.strictObject({
    kind: z.literal("note"),
    id: resourceId,
    expectedRevision: revision,
  }),
]);
const clipSourceFields = {
  url: clipUrl,
  title: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((s) => !!safeText(s)),
  capturedAt: z.iso.datetime(),
  mode: z.enum(["selection", "article"]),
};
export const webClipSourceSchema = z
  .strictObject({
    ...clipSourceFields,
    canonicalUrl: z.string().max(4096),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    site: z.string().min(1).max(255),
    id: z.string().uuid(),
  })
  .superRefine((source, ctx) => {
    try {
      if (
        source.canonicalUrl === normalizeClipUrl(source.url) &&
        source.site === new URL(source.url).hostname
      )
        return;
    } catch {}
    ctx.addIssue({ code: "custom", message: "Invalid URL metadata" });
  });
export type WebClipSource = z.infer<typeof webClipSourceSchema>;
export const webClipInput = z.strictObject({
  ...clipSourceFields,
  text: z
    .string()
    .trim()
    .min(1)
    .max(100000)
    .refine((s) => !!safeText(s)),
  target: webClipTarget.default({ kind: "inbox" }),
  tagIds: z
    .array(z.string().regex(/^nt-[\w-]{1,100}$/))
    .max(30)
    .default([]),
  mutationId: z.string().uuid(),
});
export type WebClipInput = z.output<typeof webClipInput>;

export function clipTargetEligible(r?: Resource): boolean {
  return (
    !!r &&
    !r.deleted &&
    !r.purged &&
    !r.detailOf &&
    r.id !== HOME_BOARD_ID &&
    !isMapId(r.id) &&
    (r.kind === "folder" ||
      (r.kind === "note" && !r.pageStyle?.board && !r.pageStyle?.locked))
  );
}

function paragraph(value: string): Block {
  return {
    type: "paragraph",
    attrs: { block_id: crypto.randomUUID() },
    ...(value ? { content: [{ type: "text", text: value }] } : {}),
  };
}
function metadataBlock(source: WebClipSource): Block {
  return {
    type: "paragraph",
    attrs: { block_id: crypto.randomUUID() },
    content: [
      { type: "text", text: "来源：" },
      {
        type: "text",
        text: source.url,
        marks: [{ type: "link", attrs: { href: source.url } }],
      },
      { type: "text", text: " · " + source.site + " · " + source.capturedAt },
    ],
  };
}
export function applyWebClip(
  input: WebClipInput,
  original: Resource | undefined,
  config: NoteLibrary,
): Extract<Resource, { kind: "note" }> {
  const clip = webClipInput.parse(input);
  if (
    clip.target.kind !== "inbox" &&
    (!original ||
      original.id !== clip.target.id ||
      original.revision !== clip.target.expectedRevision ||
      original.kind !== clip.target.kind ||
      !clipTargetEligible(original))
  )
    throw Error("Invalid clip target");
  const adding = clip.target.kind !== "note";
  const note: Resource = adding
    ? {
        id: "mcp-" + clip.mutationId,
        kind: "note",
        parent: clip.target.kind === "folder" ? clip.target.id : null,
        revision: 0,
        title: safeText(clip.title),
        doc: { type: "doc", content: [] },
      }
    : structuredClone(original!);
  if (note.kind !== "note" || (note.webClips?.length ?? 0) >= 200)
    throw Error("Clip limit");
  const source = webClipSourceSchema.parse({
    id: clip.mutationId,
    mode: clip.mode,
    url: clip.url,
    canonicalUrl: normalizeClipUrl(clip.url),
    contentHash: clipTextHash(clip.text),
    site: new URL(clip.url).hostname,
    title: safeText(clip.title),
    capturedAt: clip.capturedAt,
  });
  if (!adding) note.revision++;
  const heading: Block[] = adding
    ? []
    : [
        {
          type: "heading",
          attrs: { level: 2, block_id: crypto.randomUUID() },
          content: [{ type: "text", text: source.title }],
        },
      ];
  // Plain text only: no source HTML, scripts or remote assets are persisted.
  const lines = safeText(clip.text).replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 1000)
    lines.splice(999, lines.length, lines.slice(999).join("\n"));
  note.doc.content = [
    ...(note.doc.content ?? []),
    ...heading,
    metadataBlock(source),
    ...lines.map(paragraph),
  ];
  note.webClips = [...(note.webClips ?? []), source];
  if (clip.target.kind === "inbox")
    (note.reminders ??= []).push({
      id: clip.mutationId,
      title: "网页剪藏：" + source.title.slice(0, 480),
      due: Date.now(),
    });
  const resolved = clip.tagIds.map((id) => canonicalTag(config.tags ?? [], id));
  if (resolved.some((id) => !id)) throw Error("Invalid clip tag");
  let next = adding ? applyNoteDefaults(note, config) : note;
  if (resolved.length)
    next = withNoteMetadata(next, config, {
      tagIds: [
        ...new Set([...noteTagIds(next, config), ...(resolved as string[])]),
      ],
    });
  if (next.kind !== "note") throw Error("Invalid note");
  return next;
}
