import { profile, online } from "./spaces";
import { useEffect, useState } from "react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Picker } from "./TableControls";
import { tr } from "./i18n";
import { api } from "./sync";
import {
  settings,
  policy,
  policyKey,
  clearRounds,
  type Settings,
  problem,
} from "./ai-client";
const opts = (a: string[]) => a.map((value) => ({ value, label: value }));
export function AISettings() {
  const [data, set] = useState<Settings>(),
    [msg, report] = useState(""),
    [busy, wait] = useState(false),
    [mode, choose] = useState(policy),
    [show, toggle] = useState(false),
    [id, name] = useState(""),
    [base, url] = useState(""),
    [key, secret] = useState(""),
    [models, list] = useState(""),
    [confirm, ask] = useState(false);
  async function send(body = { action: "status" } as Record<string, unknown>) {
    wait(true);
    report("");
    try {
      if (body.action === "models") {
        list(
          (
            await api<{ models: string[] }>("ai/settings", "POST", body)
          ).models.join(","),
        );
        return;
      }
      const s = await settings(body);
      if (body.action === "test") {
        report(tr("连接成功"));
        return;
      }
      set(s);
      window.dispatchEvent(new CustomEvent("ai-config", { detail: s }));
      url(s.bases[0] ?? "");
      if (body.action === "add") {
        secret("");
        list("");
        name("");
        toggle(false);
      }
      if (body.action !== "status") report(tr("已保存"));
    } catch (e) {
      report(problem(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (profile) void send();
  }, []);
  const current = data?.services.find((s) => s.id === data.provider);
  return (
    <section id="setting-ai" tabIndex={-1} className="grid gap-4">
      <div data-search={tr("模型服务")}>
        <h2>Luma AI</h2>
        <p>{tr("登录后可使用云端模型。仅发送你确认的上下文和对话。")}</p>
      </div>
      {data && current && (
        <>
          <div className="settings-row">
            <strong>{tr("模型服务")}</strong>
            <Button variant="outline" onClick={() => toggle(!show)}>
              {tr("添加服务")}
            </Button>
          </div>
          {show && (
            <div className="grid gap-2 p-3 rounded-lg border border-border">
              OpenAI Compatible
              <Input
                placeholder={tr("服务名称（英文或数字）")}
                value={id}
                onChange={(e) => name(e.target.value)}
              />
              <Picker
                label="Base URL"
                value={base}
                options={opts(data.bases)}
                change={(v) => {
                  url(v);
                  secret("");
                  list("");
                }}
              />
              <Input
                type="password"
                autoComplete="off"
                placeholder="API Key"
                value={key}
                onChange={(e) => secret(e.target.value)}
              />
              <Input
                placeholder={tr("模型 ID，逗号分隔")}
                value={models}
                onChange={(e) => list(e.target.value)}
              />
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  disabled={busy || !key}
                  onClick={() => send({ action: "models", base, key })}
                >
                  {tr("读取模型")}
                </Button>
                <Button
                  disabled={busy || !key || !id || !models}
                  onClick={() =>
                    send({
                      action: "add",
                      service: {
                        id,
                        base,
                        key,
                        models: models
                          .split(",")
                          .map((m) => m.trim())
                          .filter(Boolean),
                      },
                    })
                  }
                >
                  {tr("保存")}
                </Button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Picker
              label={tr("模型服务")}
              value={data.provider}
              options={opts(data.services.map((s) => s.id))}
              change={(provider) =>
                set({
                  ...data,
                  provider,
                  model: data.services.find((s) => s.id === provider)!
                    .models[0],
                })
              }
            />
            <Picker
              label={tr("默认模型")}
              value={data.model}
              options={opts(current.models)}
              change={(model) => set({ ...data, model })}
            />
            <Button
              variant="outline"
              disabled={busy || !current.available}
              onClick={() =>
                send({
                  action: "test",
                  provider: data.provider,
                  model: data.model,
                })
              }
            >
              {tr("测试连接")}
            </Button>
            {current.base && (
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => send({ action: "remove", id: data.provider })}
              >
                {tr("移除服务")}
              </Button>
            )}
          </div>
          {!current.available && (
            <small>{tr("服务未配置，请检查 Worker 绑定或添加服务")}</small>
          )}
          <div className="settings-row" data-search={tr("今日用量")}>
            <span>
              {tr("今日用量")} · {data.used} / {data.limit} (UTC)
            </span>
            <Input
              type="number"
              min={1}
              max={1000}
              className="max-w-24"
              aria-label={tr("每日调用上限")}
              value={data.limit}
              onChange={(e) => set({ ...data, limit: Number(e.target.value) })}
            />
            <Button
              disabled={busy || !current.available}
              onClick={() =>
                send({
                  action: "defaults",
                  provider: data.provider,
                  model: data.model,
                  limit: data.limit,
                })
              }
            >
              {tr("保存默认模型")}
            </Button>
          </div>
        </>
      )}
      {msg && (
        <div role="status">
          {msg}{" "}
          <Button variant="ghost" disabled={busy} onClick={() => send()}>
            {tr("刷新")}
          </Button>
        </div>
      )}
      <div className="settings-row" data-search={tr("AI 权限")}>
        <div>
          <h3>{tr("AI 权限")}</h3>
          <p>
            {tr(
              "发送时会将问题和引用内容交给当前模型。自动执行仅限当前页的追加、记录新增和更新，删除和跨页修改仍需确认。",
            )}
          </p>
        </div>
        <Picker
          label={tr("AI 权限")}
          value={mode}
          options={["read", "propose", "auto", "execute"].map((value, i) => ({
            value,
            label: tr(["只读", "先确认再应用", "自动追加", "自动执行"][i]),
          }))}
          change={(v) => {
            localStorage.setItem(policyKey, v);
            window.dispatchEvent(new Event("ai-policy"));
            choose(v);
          }}
        />
      </div>
      <div className="settings-row" data-search={tr("清空 AI 历史")}>
        <span>
          {online
            ? "本机操作记录和云端最近 100 轮会话摘要"
            : tr("本机对话与内置 AI 操作记录")}
        </span>
        <Button
          variant="destructive"
          onClick={() =>
            confirm
              ? void clearRounds()
                  .then(() => ask(false))
                  .catch(() => report("云端清空失败，请重试"))
              : ask(true)
          }
        >
          {tr(confirm ? "确认清空？" : "清空 AI 历史")}
        </Button>
      </div>
    </section>
  );
}
