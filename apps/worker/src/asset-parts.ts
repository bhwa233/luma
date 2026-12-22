import { assetHash, assetHasher, partLength } from "@luma/contracts";
import type { Env } from "./env";
import { z } from "zod";
export const hash = z.string().regex(/^[0-9a-f]{64}$/);
export const manifest = z.object({
  assetId: hash,
  name: z.string().min(1).max(512),
  type: z.string().max(160),
  parts: z.array(hash).min(1).max(80),
  createdAt: z.number().optional(),
});
const key = (id: string) => "asset-parts/" + id;
export async function putPart(env: Env, id: string, data: string) {
  if (!data || data.length > partLength || assetHash(data) !== id)
    throw Error("附件校验失败");
  await env.FILES.put(key(id), data, { onlyIf: { etagDoesNotMatch: "*" } });
}
export async function complete(env: Env, input: unknown) {
  const { assetId, parts, name, type, createdAt } = manifest.parse(input);
  const h = assetHasher();
  for (const [i, id] of parts.entries()) {
    const obj = await env.FILES.get(key(id));
    if (!obj) throw Error("缺少分片");
    h.append(await obj.text(), i === parts.length - 1);
  }
  const result = h.finish();
  if (result.id !== assetId) throw Error("附件校验失败");
  await env.FILES.put(
    "assets/" + assetId,
    JSON.stringify({
      ...result,
      name,
      type,
      parts,
      createdAt: createdAt ?? Date.now(),
    }),
    { onlyIf: { etagDoesNotMatch: "*" } },
  );
}
export async function readPart(env: Env, assetId: string, n: number) {
  const meta = await (
    await env.FILES.get("assets/" + assetId)
  )?.json<{ parts?: string[] }>();
  const id = meta?.parts?.[n];
  if (!id) return;
  return (await env.FILES.get(key(id)))?.text();
}
