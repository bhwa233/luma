export const MAX_DRAFTS = 30;
export function serviceOrigin(input) {
  const u = new URL(input.trim());
  if (
    u.username ||
    u.password ||
    u.hash ||
    u.search ||
    u.pathname !== "/" ||
    (u.protocol !== "https:" &&
      !(
        u.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(u.hostname)
      ))
  )
    throw Error("服务地址必须是 HTTPS 站点（本地测试可用 localhost）。");
  return u.origin;
}
export function hostPermission(origin) {
  const u = new URL(serviceOrigin(origin));
  return u.protocol + "//" + u.hostname + "/*";
}
export function requirePage(capture) {
  const url = new URL(capture.url);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    capture.url.length > 2048
  )
    throw Error("此网页地址不能剪藏。");
  return capture;
}
export async function callApi(config, operation, data, fetcher = fetch) {
  if (!["list_clip_targets", "clip_web_page"].includes(operation))
    throw Error("剪藏扩展不支持此操作");
  if (!config?.origin || !config?.token) throw Error("请先配置剪藏密钥。");
  const response = await fetcher(
    serviceOrigin(config.origin) + "/api/v1/" + operation,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + config.token,
      },
      body: JSON.stringify(data),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(15000),
    },
  );
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = Error(
      response.status === 401 || response.status === 403
        ? "密钥已过期或无剪藏权限，请重新配置。"
        : response.status === 409
          ? "目标版本已变更或原剪藏已回收，请在 Luma 核对后重新选择。"
          : response.status >= 500
            ? "服务暂不可用，草稿已保留。"
            : "剪藏未通过服务端校验，请核对内容和目标。",
    );
    error.status = response.status;
    throw error;
  }
  if (!body || typeof body !== "object")
    throw Error("服务响应无效，草稿已保留。");
  return body;
}
export function upsertDraft(drafts, draft) {
  const index = drafts.findIndex(
    (d) => d.payload.mutationId === draft.payload.mutationId,
  );
  if (index >= 0) return drafts.map((d, i) => (i === index ? draft : d));
  if (drafts.length >= MAX_DRAFTS)
    throw Error("本地草稿已满，请先处理或删除其他草稿。");
  return [draft, ...drafts];
}
export function retryAllowed(draft, config) {
  return !!config && (!draft.connectionId || draft.connectionId === config.id);
}
