import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

export const assetLimit = 200 * 1024 * 1024;
export const partLength = 4 * 1024 * 1024;
export function assetBytes(data: string) {
  return (
    (data.length / 4) * 3 -
    (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0)
  );
}
// Existing IDs hash the JSON string, including its quotes. Base64 never needs escaping.
export function assetHasher() {
  const encoder = new TextEncoder(),
    hash = sha256.create().update(encoder.encode('"'));
  let size = 0;
  return {
    append(chunk: string, last: boolean) {
      if (
        chunk.length > partLength ||
        chunk.length % 4 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(chunk) ||
        (!last && chunk.includes("="))
      )
        throw Error("附件校验失败");
      size += assetBytes(chunk);
      if (size > assetLimit) throw Error("单个附件不能超过 200 MB");
      hash.update(encoder.encode(chunk));
    },
    finish() {
      return {
        id: bytesToHex(hash.update(encoder.encode('"')).digest()),
        size,
      };
    },
  };
}
export function assetHash(data: string) {
  const h = assetHasher();
  for (let i = 0; i < data.length; i += partLength)
    h.append(data.slice(i, i + partLength), i + partLength >= data.length);
  return h.finish().id;
}
