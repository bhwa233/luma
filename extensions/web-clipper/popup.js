import { capturePage } from "./capture.js";
import {
  callApi,
  serviceOrigin,
  hostPermission,
  requirePage,
  retryAllowed,
  upsertDraft,
} from "./state.js";

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries(
  [...document.querySelectorAll("[id]")].map((el) => [el.id, el]),
);
let capture,
  config,
  cache = { items: [], tags: [], offset: 0, more: false };
let drafts = [],
  selectedTags = [],
  target = { kind: "inbox" },
  mode = "article";
let busy = false,
  active,
  checkedConnection = false,
  editingId;
const locale = "zh-CN";
function notice(message, error = false, result) {
  ui.status.hidden = !message;
  ui.status.classList.toggle("error", error);
  ui.status.textContent = message;
  if (message && (error || result))
    requestAnimationFrame(() => ui.status.scrollIntoView({ block: "nearest" }));
  if (result?.id && config) {
    const open = document.createElement("button");
    open.textContent = "打开原笔记";
    open.className = "text-button";
    open.onclick = () =>
      chrome.tabs.create({
        url: config.origin + "/#" + encodeURIComponent(result.id),
      });
    ui.status.append(" ", open);
  }
}
function lock(value) {
  busy = value;
  ui.send.disabled = value || !capture || !config || !ui.preview.value.trim();
  ui.draft.disabled = value || !capture || !ui.preview.value.trim();
  ui.check.disabled = value;
  ui.saveSettings.disabled = value;
  ui.searchTargets.disabled = value || !config;
  ui.moreTargets.disabled = value || !config;
  for (const el of ui.draftList.querySelectorAll("button")) el.disabled = value;
}
function updateConnection(connected = checkedConnection) {
  checkedConnection = connected;
  ui.connection.classList.toggle("connected", connected);
  const expires = config?.expiresAt;
  const label = config
    ? connected
      ? "已连接 · 令牌将在 " +
        Math.max(1, Math.ceil((expires - Date.now()) / 86400000)) +
        " 天内失效"
      : navigator.onLine
        ? "已配置 · 待检查连接"
        : "离线 · 可保存本地草稿"
    : "尚未配置剪藏密钥";
  const dot = document.createElement("span");
  dot.className = "dot";
  ui.connection.replaceChildren(dot, document.createTextNode(label));
  lock(busy);
}
function updateCapture(src) {
  capture = src;
  ui.pageTitle.textContent = src.title;
  ui.site.textContent = src.site;
  ui.date.textContent = new Date(src.capturedAt).toLocaleDateString(locale);
  ui.sourceUrl.textContent = src.url;
  ui.sourceUrl.title = src.url;
  ui.sourceUrlFull.textContent = src.url;
  ui.title.value = src.title;
  ui.selection.disabled = !src.selection;
  setMode(src.selection ? "selection" : "article");
}
function setMode(value) {
  if (!capture) return;
  mode = value;
  ui.selection.setAttribute("aria-pressed", String(value === "selection"));
  ui.article.setAttribute("aria-pressed", String(value === "article"));
  ui.preview.value = capture[value] ?? "";
  ui.length.textContent =
    ui.preview.value.length.toLocaleString(locale) +
    " 字" +
    (capture.truncated?.[value] ? " · 已截取前 100,000 字" : "");
  lock(busy);
}
function renderTags() {
  ui.addTag.replaceChildren(
    new Option(cache.tags.length ? "添加标签…" : "暂无可用标签", ""),
  );
  for (const tag of cache.tags)
    if (!selectedTags.includes(tag.id))
      ui.addTag.append(new Option(tag.name, tag.id));
  ui.addTag.disabled = !cache.tags.length || selectedTags.length >= 30;
  ui.tags.replaceChildren();
  for (const id of selectedTags) {
    const button = document.createElement("button");
    const label = cache.tags.find((t) => t.id === id)?.name ?? id;
    button.textContent = label + " ×";
    button.setAttribute("aria-label", "移除标签 " + label);
    button.onclick = () => {
      selectedTags = selectedTags.filter((v) => v !== id);
      renderTags();
    };
    ui.tags.append(button);
  }
}
function renderTargets() {
  const kind = ui.targetKind.value;
  ui.chooseTarget.hidden = kind === "inbox";
  const selected = target.kind === kind ? target.id : "";
  ui.target.replaceChildren(new Option("请选择", ""));
  for (const item of cache.items.filter((r) => r.kind === kind))
    ui.target.append(
      new Option(
        (item.path ? item.path + " / " : "") +
          item.title +
          " · " +
          item.id.slice(-8),
        item.id,
      ),
    );
  if (selected && cache.items.some((r) => r.id === selected))
    ui.target.value = selected;
  else if (kind !== "inbox") target = { kind };
  ui.moreTargets.hidden = !cache.more || kind === "inbox";
  renderTags();
}
async function storeCache(data) {
  cache = data;
  if (config)
    await chrome.storage.local.set({
      targetCache: { connectionId: config.id, ...cache },
    });
  renderTargets();
}
async function loadTargets(append = false, query = "", kind) {
  if (!config) return;
  try {
    const data = await callApi(config, "list_clip_targets", {
      ...(query ? { query } : {}),
      ...(kind ? { kind } : {}),
      offset: append ? cache.offset : 0,
      limit: 100,
    });
    if (
      !data.clipper ||
      !Array.isArray(data.items) ||
      !Array.isArray(data.tags) ||
      !Number.isFinite(data.expiresAt)
    )
      throw Error("请使用专用网页剪藏密钥，不要使用通用密钥。");
    config.expiresAt = data.expiresAt;
    await chrome.storage.local.set({ config });
    const items = append
      ? [
          ...new Map(
            [...cache.items, ...data.items].map((r) => [r.id, r]),
          ).values(),
        ]
      : data.items;
    await storeCache({
      items,
      tags: data.tags,
      offset: data.offset + data.items.length,
      more: data.more,
    });
    updateConnection(true);
  } catch (e) {
    updateConnection(false);
    notice(e.message || "无法刷新目标，已保留本地列表。", true);
  }
}
function showSettings(show) {
  ui.clipView.hidden = show;
  ui.clipFooter.hidden = show;
  ui.settingsView.hidden = !show;
  ui.settingsFooter.hidden = !show;
  ui.back.hidden = !show;
  ui.brand.hidden = show;
  ui.settings.hidden = show;
  ui.heading.textContent = show ? "剪藏设置" : "网页剪藏";
  if (show) {
    ui.origin.value = config?.origin ?? "";
    ui.token.value = "";
    ui.token.placeholder = config ? "已保存专用密钥（留空保持）" : "luma_…";
    ui.connectionResult.textContent = "";
    ui.connectionResult.className = "muted";
  }
}
function settingsInput() {
  const origin = serviceOrigin(ui.origin.value);
  const token =
    ui.token.value.trim() || (config?.origin === origin ? config.token : "");
  if (!token || !/^luma_[a-zA-Z0-9_-]{20,180}$/.test(token))
    throw Error("请输入 Luma 网页剪藏密钥。");
  return { origin, token };
}
async function removeUnusedOrigins(keep) {
  const all = await chrome.permissions.getAll();
  const others = (all.origins ?? []).filter((origin) => origin !== keep);
  if (others.length) await chrome.permissions.remove({ origins: others });
}
async function checkSettings(save = false) {
  if (busy) return;
  try {
    const input = settingsInput();
    lock(true);
    const pattern = hostPermission(input.origin);
    // Permission request is directly tied to the user's Check/Save click.
    if (!(await chrome.permissions.request({ origins: [pattern] })))
      throw Error("未授权该服务地址。");
    const data = await callApi(input, "list_clip_targets", {
      offset: 0,
      limit: 100,
    });
    if (
      data.clipper !== true ||
      !Number.isFinite(data.expiresAt) ||
      data.expiresAt <= Date.now()
    )
      throw Error(
        "请创建并使用专用网页剪藏密钥（7 天有效期），通用密钥不予保存。",
      );

    ui.connectionResult.textContent = "● 连接正常 · 专用剪藏密钥";
    ui.connectionResult.className = "muted ok";
    if (save) {
      const same =
        config &&
        config.origin === input.origin &&
        config.token === input.token;
      config = {
        ...input,
        id: same ? config.id : crypto.randomUUID(),
        expiresAt: data.expiresAt,
      };
      ui.token.value = "";
      await chrome.storage.local.set({ config });
      await removeUnusedOrigins(pattern);
      if (!same) {
        selectedTags = [];
        target = { kind: "inbox" };
        ui.targetKind.value = "inbox";
      }
      await storeCache({
        items: data.items,
        tags: data.tags,
        offset: data.offset + data.items.length,
        more: data.more,
      });
      updateConnection(true);
      renderDrafts();
      showSettings(false);
      notice("剪藏连接已保存。");
    }
  } catch (e) {
    ui.connectionResult.textContent =
      e.message || "连接失败，请核对服务地址和密钥。";
    ui.connectionResult.className = "muted problem";
  } finally {
    lock(false);
  }
}
function makePayload() {
  if (!capture) throw Error("当前网页无法剪藏");
  const title = ui.title.value.trim(),
    text = ui.preview.value.trim();
  if (!title || !text) throw Error("标题和剪藏内容不能为空。");
  if (ui.targetKind.value !== "inbox" && !target.id)
    throw Error("请先选择具体的保存目标。");
  const payload = {
    title,
    url: capture.url,
    capturedAt: capture.capturedAt,
    mode,
    text,
    target,
    tagIds: [...selectedTags],
  };
  const fingerprint = JSON.stringify(payload);
  if (active?.fingerprint !== fingerprint)
    active = { fingerprint, mutationId: crypto.randomUUID() };
  return { ...payload, mutationId: active.mutationId };
}
async function mutateDrafts(change) {
  const update = async () => {
    // Serialize storage read/modify/write across browser windows. Each retry
    // still uses the original UUID and payload, regardless of popup lifetime.
    const stored = await chrome.storage.local.get(["drafts"]);
    const next = change(stored.drafts ?? []);
    await chrome.storage.local.set({ drafts: next });
    drafts = next;
    renderDrafts();
  };
  if (navigator.locks)
    await navigator.locks.request("luma-web-clipper-drafts", update);
  else await update();
}
async function putDraft(draft, replaceId) {
  await mutateDrafts((latest) =>
    upsertDraft(
      replaceId
        ? latest.filter((d) => d.payload.mutationId !== replaceId)
        : latest,
      draft,
    ),
  );
}
async function discardDraft(draft) {
  await mutateDrafts((latest) =>
    latest.filter((d) => d.payload.mutationId !== draft.payload.mutationId),
  );
}
function newDraft(payload) {
  const existing = drafts.find(
    (d) => d.payload.mutationId === payload.mutationId,
  );
  return (
    existing ?? {
      payload,
      createdAt: new Date().toISOString(),
      connectionId: config?.id ?? null,
      origin: config?.origin ?? null,
      state: "queued",
      reason: "待发送",
    }
  );
}
async function sendDraft(draft, rebind = false) {
  if (!config) {
    await putDraft({ ...draft, state: "queued", reason: "尚未配置密钥" });
    showSettings(true);
    return;
  }
  if (!retryAllowed(draft, config) && !rebind) {
    notice("草稿属于旧连接，请手动确认后再发送。", true);
    return;
  }
  const currentConfig = (await chrome.storage.local.get(["config"])).config;
  if (currentConfig?.id !== config.id) {
    await putDraft({
      ...draft,
      state: "queued",
      reason: "连接已在另一弹窗变更",
    });
    notice("连接已变更，请重新打开剪藏窗口，草稿没有发送。", true);
    return;
  }
  const current = {
    ...draft,
    connectionId: config.id,
    origin: config.origin,
    state: "queued",
    reason: "发送中 / 待确认",
  };
  // Persist first: if Chrome closes the popup or the response is lost, the original
  // mutationId and payload survive and can safely be replayed.
  await putDraft(current);
  try {
    const result = await callApi(config, "clip_web_page", current.payload);
    if (
      typeof result.id !== "string" ||
      !Number.isInteger(result.revision) ||
      typeof result.duplicate !== "boolean"
    )
      throw Error("服务响应无法确认，保留草稿。");
    if (result.conflict === "different-content") {
      await putDraft({
        ...current,
        state: "conflict",
        reason: "同网址已有其他剪藏内容；未写入本次选区。",
        mergeTarget: {
          kind: "note",
          id: result.id,
          expectedRevision: result.revision,
        },
      });
      notice(
        "同网址已有其他内容，本次内容未丢失。请在草稿中选择追加到原笔记。",
        true,
        result,
      );
      return;
    }
    await discardDraft(current);
    active = undefined;
    notice(
      result.duplicate
        ? "已有相同剪藏，已复用原笔记（没有重复写入）。"
        : "已保存到 Luma。",
      false,
      result,
    );
    updateConnection(true);
  } catch (e) {
    await putDraft({
      ...current,
      state: e.status === 409 ? "conflict" : "queued",
      reason: e.message || "网络中断，待重试",
    });
    if (e.status === 401 || e.status === 403 || !e.status)
      updateConnection(false);
    notice(
      (e.status ? e.message + " " : "网络中断或响应未确认，") +
        "草稿已保留；重试不会重复写入。",
      true,
    );
  }
}
async function run(task) {
  if (busy) return;
  lock(true);
  try {
    await task();
  } catch (e) {
    notice(e.message || "操作失败", true);
  } finally {
    lock(false);
  }
}
function renderDrafts() {
  ui.draftSection.hidden = !drafts.length;
  ui.draftCount.textContent = String(drafts.length);
  ui.draftList.replaceChildren();
  for (const draft of drafts) {
    const entry = document.createElement("article");
    entry.className = "draft-entry";
    const title = document.createElement("strong");
    title.textContent = draft.payload.title;
    const small = document.createElement("p");
    small.className = "muted";
    small.textContent = draft.reason + " · " + (draft.origin ?? "未绑定连接");
    const row = document.createElement("div");
    row.className = "row";
    const action = (label, task) => {
      const button = document.createElement("button");
      button.textContent = label;
      button.disabled = busy;
      button.onclick = () => run(task);
      row.append(button);
    };
    const bound = retryAllowed(draft, config);
    if (draft.mergeTarget && bound) {
      action("追加到原笔记", async () => {
        if (!confirm("仅追加这份草稿到原剪藏笔记，不会新建第二篇。确认？"))
          return;
        const payload = {
          ...draft.payload,
          target: draft.mergeTarget,
          mutationId: crypto.randomUUID(),
        };
        const next = {
          ...draft,
          payload,
          state: "queued",
          reason: "等待追加",
          mergeTarget: undefined,
        };
        await putDraft(next, draft.payload.mutationId);
        await sendDraft(next);
      });
    } else {
      action(bound ? "重试" : "使用当前连接重试", async () => {
        if (
          !bound &&
          config &&
          !confirm(
            "这份草稿来自旧连接，可能已在原工作区保存。确认向当前 Luma 发送？",
          )
        )
          return;
        await sendDraft(draft, !bound);
      });
    }
    if (draft.state === "conflict" && bound) {
      action("重新选择目标", async () => {
        editingId = draft.payload.mutationId;
        active = undefined;
        const p = draft.payload;
        updateCapture({
          title: p.title,
          url: p.url,
          site: new URL(p.url).hostname,
          capturedAt: p.capturedAt,
          selection: p.mode === "selection" ? p.text : "",
          article: p.mode === "article" ? p.text : "",
        });
        setMode(p.mode);
        ui.article.disabled = p.mode !== "article";
        selectedTags = [...p.tagIds];
        target = { kind: p.target.kind };
        ui.targetKind.value = p.target.kind;
        renderTargets();
        if (p.target.kind !== "inbox" && config)
          await loadTargets(false, "", p.target.kind);
        notice("正在使用已保存的草稿内容，请明确重新选择目标后保存。");
        ui.clipView.scrollTop = 0;
      });
    }
    action("删除草稿", async () => {
      if (confirm("只删除本地草稿，不会删除 Luma 笔记。确认？"))
        await discardDraft(draft);
    });
    entry.append(title, small, row);
    ui.draftList.append(entry);
  }
}
ui.settings.onclick = () => showSettings(true);
ui.back.onclick = () => {
  showSettings(false);
  void removeUnusedOrigins(config ? hostPermission(config.origin) : "").catch(
    () => {},
  );
};
ui.check.onclick = () => void checkSettings();
ui.saveSettings.onclick = () => void checkSettings(true);
ui.selection.onclick = () => setMode("selection");
ui.article.onclick = () => setMode("article");
ui.addTag.onchange = () => {
  if (ui.addTag.value && selectedTags.length < 30)
    selectedTags.push(ui.addTag.value);
  renderTags();
};
ui.targetKind.onchange = () => {
  target = { kind: ui.targetKind.value };
  renderTargets();
  if (target.kind !== "inbox" && config)
    void run(() => loadTargets(false, ui.targetSearch.value, target.kind));
};
ui.searchTargets.onclick = () =>
  void run(() =>
    loadTargets(false, ui.targetSearch.value, ui.targetKind.value),
  );
ui.moreTargets.onclick = () =>
  void run(() => loadTargets(true, ui.targetSearch.value, ui.targetKind.value));
ui.target.onchange = () => {
  const chosen = cache.items.find((r) => r.id === ui.target.value);
  target = chosen
    ? { kind: chosen.kind, id: chosen.id, expectedRevision: chosen.revision }
    : { kind: ui.targetKind.value };
};
ui.draft.onclick = () =>
  void run(async () => {
    await putDraft(newDraft(makePayload()), editingId);
    editingId = undefined;
    notice("已保存在本地草稿，未发送网页内容。");
  });
ui.send.onclick = () =>
  void run(async () => {
    const draft = newDraft(makePayload());
    if (draft.mergeTarget) {
      notice("同网址已有其他内容，请从本地草稿明确选择追加到原笔记。", true);
      return;
    }
    if (editingId) {
      await putDraft(draft, editingId);
      editingId = undefined;
    }
    await sendDraft(draft);
  });
window.addEventListener("offline", () => updateConnection(false));
async function start() {
  await chrome.storage.local.setAccessLevel?.({
    accessLevel: "TRUSTED_CONTEXTS",
  });
  const stored = await chrome.storage.local.get([
    "config",
    "drafts",
    "targetCache",
  ]);
  config = stored.config;
  drafts = stored.drafts ?? [];
  if (
    stored.targetCache &&
    config &&
    stored.targetCache.connectionId === config.id
  )
    cache = stored.targetCache;
  await removeUnusedOrigins(config ? hostPermission(config.origin) : "").catch(
    () => {},
  );
  renderDrafts();
  renderTargets();
  updateConnection(false);
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab?.id) throw Error("没有可剪藏的网页。");
    const [injected] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: capturePage,
    });
    updateCapture(requirePage(injected?.result));
  } catch {
    ui.pageTitle.textContent = "当前网页不可剪藏";
    ui.preview.value = "";
    lock(false);
    notice("在普通 HTTPS / HTTP 网页上点击扩展图标可剪藏。", true);
  }
  if (config) await loadTargets();
  else if (!drafts.length) showSettings(true);
}
void start().catch((e) => notice(e.message || "初始化失败", true));
