import {
  digest,
  assetHash,
  replay,
  validateResources,
  type Entry,
  type Annotation,
  type Resource,
} from "@luma/contracts";
export type Asset = {
  createdAt?: number;
  id: string;
  data: string;
  type: string;
  name: string;
};
export interface Backup {
  assets: Asset[];
  format: "luma-1";
  createdAt: string;
  resources: Resource[];
  history: Entry[];
  annotations: Annotation[];
  heads: [string[], string][];
  checksum: string;
}
export function readBackup(raw: string): Backup {
  const data: Backup = JSON.parse(raw, (k, v) => {
    if (["constructor", "prototype", "__proto__"].includes(k))
      throw Error("备份包含非法属性");
    return v;
  });
  const { checksum, ...body } = data;
  if (data.format !== "luma-1" || digest(body) !== checksum)
    throw Error("文件格式或校验和错误");
  validateResources(data.resources);
  if (
    !Array.isArray(data.assets) ||
    data.assets.some(
      (a) =>
        typeof a.data !== "string" ||
        typeof a.name !== "string" ||
        typeof a.type !== "string" ||
        (a.data.startsWith("data:")
          ? !/^data:[\w.+-]+\/[\w.+-]+;base64,[A-Za-z0-9+/]*={0,2}$/.test(
              a.data,
            ) ||
            a.data.length > 6000000 ||
            digest(a.data) !== a.id
          : assetHash(a.data) !== a.id),
    )
  )
    throw Error("附件校验失败");
  const logs = new Map<string, Entry[]>();
  for (const e of data.history) {
    const list = logs.get(e.resourceId) ?? [];
    list.push(e);
    logs.set(e.resourceId, list);
  }
  for (const item of data.resources) {
    const list = logs.get(item.id);
    if (!list || digest(replay(list, list.length - 1, true)) !== digest(item))
      throw Error("历史记录与资源不匹配");
    logs.delete(item.id);
  }
  if (
    logs.size ||
    data.annotations.some(
      (a) =>
        [a.id, a.message, a.name].some((k) => typeof k !== "string") ||
        typeof a.starred !== "boolean",
    ) ||
    data.heads.some(
      ([k, v]) =>
        !Array.isArray(k) ||
        k.length !== 3 ||
        !k.every((id) => typeof id === "string") ||
        typeof v !== "string",
    )
  )
    throw Error("备份索引不完整");
  return data;
}
