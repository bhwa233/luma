import { partLength } from "@luma/contracts";
import type { Asset } from "@luma/repository";
export function previewType(type: string) {
  return /^(image\/(png|gif|jpeg|webp|avif)|video\/(mp4|webm|ogg|quicktime)|audio\/(mpeg|mp4|ogg|wav|x-wav|webm|aac|flac)|application\/pdf)$/.test(
    type,
  )
    ? type
    : "application/octet-stream";
}
export function urlOf(a: Asset) {
  const data = a.data.replace(/^data:[^,]+,/, ""),
    parts: Uint8Array<ArrayBuffer>[] = [];
  for (let i = 0; i < data.length; i += partLength) {
    const raw = atob(data.slice(i, i + partLength)),
      bytes = new Uint8Array(raw.length);
    for (let n = 0; n < bytes.length; n++) bytes[n] = raw.charCodeAt(n);
    parts.push(bytes);
  }
  const type = previewType(a.type);
  const blob = new Blob(parts, { type });
  return {
    url: URL.createObjectURL(blob),
    bytes: blob.size,
    type,
    name: a.name,
  };
}
