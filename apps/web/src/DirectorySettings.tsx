import { ConfirmChange } from "./ConfirmChange";
import { useEffect, useState } from "react";
import type { SheetResource } from "@luma/contracts";
import { BoardSelect } from "./BoardSelect";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { api } from "./sync";
type Config = {
  label: string;
  relation: string;
  aliases?: string;
  mode: string;
  expires?: number;
};
type Summary = {
  revision: number;
  version: number;
  slug?: string;
  reader?: string;
  config?: Config;
  events?: Array<{
    label: string;
    items: string[];
    mutationId: string;
    kind: string;
    actor: string;
    text: string;
    state: string;
    time: number;
    url?: string;
  }>;
};
export function DirectorySettings({
  table,
  synced,
  library,
}: {
  table: SheetResource;
  synced: boolean;
  library: (id: string) => string;
}) {
  const [info, show] = useState<Summary>(),
    [message, say] = useState(""),
    [pending, busy] = useState(false);
  const fields = table.fields ?? [],
    texts = fields.filter((f) => f.type === "text" && !f.system),
    links = fields.filter(
      (f) =>
        f.type === "relation" && !f.single && !f.inverse && !f.candidateView,
    );
  const [config, set] = useState<Config>({
    label: texts[0]?.id,
    relation: links[0]?.id,
    aliases: texts.find((f) => f.id === "aliases")?.id,
    mode: "read",
  });
  const [open, toggle] = useState(false);
  const [confirming, ask] = useState<"rotate" | "revoke" | "update">();
  const [audit, history] = useState(false);
  async function load() {
    const result = await api<Summary>("directory", "POST", {
      action: "directory_status",
      id: table.id,
    });
    show(result);
    if (result.config) {
      const { label, relation, aliases, mode, expires } = result.config;
      set({ label, relation, aliases, mode, expires });
    }
  }
  useEffect(() => {
    if (open && synced) load().catch(() => say("无法读取协作设置"));
  }, [table.id, open, synced]);
  async function change(data: object) {
    if (!info || pending) return;
    busy(true);
    say("");
    try {
      await api("directory", "POST", {
        ...data,
        id: table.id,
        version: info.version,
        expectedRevision: info.revision,
        mutationId: crypto.randomUUID(),
      });
      await load();
    } catch {
      say("操作失败，请刷新并检查版本、字段及名称是否唯一。");
    } finally {
      busy(false);
    }
  }
  const pick = (
    key: "label" | "relation" | "aliases",
    title: string,
    options: typeof fields,
  ) => (
    <label className="grid gap-1">
      {title}
      <BoardSelect
        label={title}
        options={[
          ...(key === "aliases" ? [{ label: "无", value: "" }] : []),
          ...options.map((f) => ({ value: f.id, label: f.title })),
        ]}
        value={config[key] ?? ""}
        change={(v) => set({ ...config, [key]: v || undefined })}
      />
    </label>
  );
  const target = links.find((f) => f.id === config.relation)?.targetTable;
  if (!table.fields?.some((f) => f.type === "relation") && !info?.slug)
    return null;
  return (
    <section className="grid gap-2 border-y py-2 text-sm">
      <Button
        variant="outline"
        onClick={() => {
          ask(undefined);
          toggle(!open);
        }}
        aria-expanded={open}
      >
        关联清单 · 协作与 API
      </Button>
      {open && (
        <>
          {!synced ? (
            <p>请先同步表格。</p>
          ) : (
            info && (
              <>
                {info.slug && (
                  <div className="flex gap-2">
                    <Button variant="ghost" onClick={() => history(false)}>
                      分享设置
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        history(true);
                        load().catch(() => say("刷新失败"));
                      }}
                    >
                      协作记录 · {info.events?.length}
                    </Button>
                  </div>
                )}
                {audit && info.slug ? (
                  <div className="grid max-h-80 overflow-auto gap-3">
                    {info.events?.map((e) => (
                      <div
                        className="grid gap-1 border-b pb-2"
                        key={e.mutationId}
                      >
                        <small>
                          {e.actor}（访客自填） ·{" "}
                          {new Date(e.time).toLocaleString()}
                        </small>
                        <strong>
                          {e.label} ·{" "}
                          {e.kind === "create"
                            ? "建议新建股票并关联"
                            : e.kind === "remove"
                              ? "建议移除"
                              : e.kind === "note"
                                ? "标注"
                                : "添加"}{" "}
                          · {e.items.join("、")}
                        </strong>
                        <span>
                          {e.text} {e.url}
                        </span>
                        <div className="flex gap-2">
                          {(e.state === "pending"
                            ? ["approve", "reject"]
                            : e.state === "applied"
                              ? ["undo"]
                              : e.state === "note"
                                ? ["resolve"]
                                : []
                          ).map((d) => (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={pending}
                              key={d}
                              onClick={() =>
                                change({
                                  action: "review_directory",
                                  event: e.mutationId,
                                  decision: d,
                                })
                              }
                            >
                              {
                                {
                                  approve: "通过",
                                  reject: "拒绝",
                                  undo: "撤销",
                                  resolve: "解决标注",
                                }[d]
                              }
                            </Button>
                          ))}
                          {
                            {
                              rejected: "已拒绝",
                              undone: "已撤销",
                              resolved: "已解决",
                              pending: "待审核",
                              applied: "已生效",
                            }[e.state]
                          }
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <>
                    {info.slug &&
                      [
                        ["协作链接", "/s/links/" + info.slug],
                        ["只读 JSON", "/api/public/links/" + info.reader],
                      ].map(([name, path]) => (
                        <div key={name} className="flex items-center gap-2">
                          <Input
                            aria-label={name}
                            readOnly
                            value={location.origin + path}
                            onFocus={(e) => e.target.select()}
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              navigator.clipboard
                                .writeText(location.origin + path)
                                .then(
                                  () => say("已复制" + name),
                                  () => say("请手动复制"),
                                )
                            }
                          >
                            复制{name}
                          </Button>
                        </div>
                      ))}
                    <div className="grid gap-2 sm:grid-cols-3">
                      {pick("label", "标签", texts)}
                      {pick("relation", "关联列", links)}
                      {pick(
                        "aliases",
                        "别名（每行一个）",
                        texts.filter((f) => f.id !== config.label),
                      )}
                    </div>
                    <BoardSelect
                      label="访客权限"
                      value={config.mode}
                      options={["read", "comment", "suggest", "edit"].map(
                        (value, i) => ({
                          value,
                          label: [
                            "仅查看",
                            "可标注",
                            "添加和移除需审核",
                            "允许直接添加，移除需审核",
                          ][i],
                        }),
                      )}
                      change={(mode) => set({ ...config, mode })}
                    />
                    <label>
                      到期时间（可选）
                      <Input
                        type="datetime-local"
                        value={
                          config.expires
                            ? new Date(
                                config.expires -
                                  new Date(config.expires).getTimezoneOffset() *
                                    60000,
                              )
                                .toISOString()
                                .slice(0, 16)
                            : ""
                        }
                        onChange={(e) =>
                          set({
                            ...config,
                            expires: e.target.value
                              ? Date.parse(e.target.value)
                              : undefined,
                          })
                        }
                      />
                    </label>
                    <p className="text-xs text-muted-foreground">
                      独立于下方快照。公开整表所选列和未来记录，不受视图筛选限制。允许添加时公开「
                      {target && library(target)}
                      」全部主字段候选。访客标注对协作者可见。重新生成将停用旧链接，旧标注和审核记录不随新链接展示。
                    </p>
                    {confirming === "update" ? (
                      <ConfirmChange
                        title="确认更新关联清单设置？"
                        description="新的权限、别名及有效期将立即生效。原分享链接、API 地址和已有标注会保留。"
                        confirm="确认更新"
                        dismiss={() => ask(undefined)}
                        accept={() => {
                          ask(undefined);
                          change({
                            action: "set_directory",
                            config,
                            keepLink: true,
                          });
                        }}
                      />
                    ) : confirming ? (
                      <div
                        role="alert"
                        className="flex flex-wrap gap-2 items-center justify-end"
                      >
                        {confirming === "rotate"
                          ? "停用旧链接并重新生成？"
                          : "撤销协作及 API 链接？"}
                        <Button variant="ghost" onClick={() => ask(undefined)}>
                          取消
                        </Button>
                        <Button
                          disabled={pending}
                          onClick={() => {
                            ask(undefined);
                            change({
                              action: "set_directory",
                              config: confirming === "rotate" ? config : null,
                            });
                          }}
                        >
                          确认
                        </Button>
                      </div>
                    ) : (
                      <div className="flex gap-2 justify-end">
                        {info.slug && (
                          <Button
                            disabled={pending}
                            variant="ghost"
                            onClick={() => {
                              ask("revoke");
                            }}
                          >
                            撤销链接
                          </Button>
                        )}
                        <Button
                          disabled={
                            !target ||
                            !config.label ||
                            pending ||
                            table.revision !== info.revision
                          }
                          onClick={() => {
                            if (info.slug) ask("rotate");
                            else change({ action: "set_directory", config });
                          }}
                        >
                          {info.slug ? "重新生成链接" : "生成协作与 API 链接"}
                        </Button>
                        {info.slug && (
                          <Button
                            className="bg-violet-600 text-white hover:bg-violet-500"
                            disabled={
                              pending ||
                              !target ||
                              table.revision !== info.revision ||
                              config.label !== info.config?.label ||
                              config.relation !== info.config?.relation
                            }
                            onClick={() => ask("update")}
                          >
                            保存更改
                          </Button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            )
          )}
          {message ? (
            <p role="status">{message}</p>
          ) : (
            open &&
            info &&
            table.revision !== info.revision && (
              <p role="status">表格版本已变化，请同步后重新打开协作设置。</p>
            )
          )}
        </>
      )}
    </section>
  );
}
