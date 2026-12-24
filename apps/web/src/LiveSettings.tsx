import { useState } from "react";
import { initialFields, type SheetResource } from "@luma/contracts";
import type { LiveConfig } from "../../worker/src/live-table";
import { api } from "./sync";
import { BoardSelect } from "./BoardSelect";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
type Status = {
  version: number;
  revision: number;
  legacy?: boolean;
  config?: LiveConfig;
  slug?: string;
  reader?: string;
};
const modes = [
  { value: "read", label: "仅查看" },
  { value: "edit", label: "可编辑" },
  { value: "full", label: "完全编辑" },
];
export function LiveSettings({
  table,
  synced,
}: {
  table: SheetResource;
  synced: boolean;
}) {
  const [open, toggle] = useState(false),
    [info, set] = useState<Status>(),
    [notice, say] = useState(""),
    [busy, wait] = useState(false);
  const [confirming, ask] = useState<"rotate" | "revoke">();
  const [draft, change] = useState<LiveConfig>({ mode: "edit", api: "off" });
  const fields = (table.fields ?? initialFields).filter(
    (f) =>
      !f.system &&
      ["text", "choice", "multi", "number", "url", "check", "date"].includes(
        f.type,
      ),
  );
  const options = fields.map((f) => ({
    value: f.id,
    label: f.title,
    type: f.type,
  }));
  const keys = options.filter((f) => f.type === "text"),
    aliases = options.filter((f) => f.type === "multi");
  async function load() {
    const s = await api<Status>("directory", "POST", {
      action: "live_table_status",
      id: table.id,
    });
    set(s);
    change(
      s.config ?? {
        mode: "edit",
        api: "off",
        key: keys[0]?.value,
        value: options.at(-1)?.value,
      },
    );
  }
  async function save(revoke = false, rotate = false) {
    if (!info || busy) return;
    ask(undefined);
    wait(true);
    try {
      const config: LiveConfig =
        draft.api === "map" ? draft : { mode: draft.mode, api: draft.api };
      await api("directory", "POST", {
        action: "set_live_table",
        id: table.id,
        version: info.version,
        expectedRevision: info.revision,
        mutationId: crypto.randomUUID(),
        config: revoke ? null : config,
        rotate,
      });
      await load();
      say(revoke ? "已撤销" : "已保存");
    } catch {
      say("保存失败，请重新打开并检查键和别名是否为空或重复。");
    } finally {
      wait(false);
    }
  }
  function link(label: string, path: string) {
    const url = location.origin + path;
    return (
      <div>
        <small>{label}</small>
        <div className="flex gap-2">
          <Input
            readOnly
            value={url}
            aria-label={label}
            onFocus={(e) => e.target.select()}
          />
          <Button
            variant="outline"
            onClick={() =>
              navigator.clipboard.writeText(url).then(
                () => say("已复制"),
                () => say("请手动复制"),
              )
            }
          >
            复制
          </Button>
        </div>
      </div>
    );
  }
  return (
    <>
      <Button
        variant="outline"
        disabled={!synced}
        onClick={() => {
          toggle(true);
          ask(undefined);
          set(undefined);
          say("");
          load().catch(() => say("读取失败"));
        }}
      >
        实时表格 · 协作与 API
      </Button>
      <Dialog open={open} onOpenChange={toggle}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-auto grid-cols-[minmax(0,1fr)]">
          <DialogTitle>分享表格</DialogTitle>
          {info?.legacy ? (
            <p>此表已有旧版关联清单。请先转换为单表，或撤销原清单链接。</p>
          ) : (
            info && (
              <>
                <div className="flex items-center justify-between">
                  访问权限
                  <BoardSelect
                    label="访问权限"
                    value={draft.mode}
                    options={modes}
                    change={(mode) =>
                      change({ ...draft, mode: mode as LiveConfig["mode"] })
                    }
                  />
                </div>
                <p className="rounded-md p-3 bg-amber-500/10 text-xs leading-5">
                  链接公开所有记录及隐藏列中的基础字段，包括未来新增的数据。
                  {draft.mode !== "read"
                    ? "任何持有者均可免登录增删和修改记录，删除会移除整行及未展示的数据。"
                    : ""}
                  {draft.mode === "full"
                    ? "还可新增和修改字段、表格视图。"
                    : ""}{" "}
                  系统、关联、附件、公式等复杂字段不共享。
                </p>
                {info.slug && link("分享链接", "/s/links/" + info.slug)}
                <div className="flex justify-between border-t pt-3">
                  独立只读 API
                  <Switch
                    aria-label="独立只读 API"
                    checked={draft.api !== "off"}
                    onCheckedChange={(on) =>
                      change({ ...draft, api: on ? "records" : "off" })
                    }
                  />
                </div>
                {draft.api !== "off" && (
                  <>
                    <div className="flex gap-1">
                      {(["records", "map", "csv"] as const).map((a, i) => (
                        <Button
                          key={a}
                          className="flex-1"
                          variant={draft.api === a ? "secondary" : "outline"}
                          aria-pressed={draft.api === a}
                          onClick={() =>
                            change({
                              ...draft,
                              api: a,
                              key: draft.key ?? keys[0]?.value,
                              value: draft.value ?? options.at(-1)?.value,
                            })
                          }
                        >
                          {["记录", "映射", "CSV"][i]}
                        </Button>
                      ))}
                    </div>
                    {draft.api === "map" && (
                      <div className="grid sm:grid-cols-3 gap-2">
                        {(["key", "aliases", "value"] as const).map((k, i) => (
                          <div key={k}>
                            {["键字段", "别名字段", "值字段"][i]}
                            <BoardSelect
                              label={["键字段", "别名字段", "值字段"][i]}
                              options={
                                i === 0
                                  ? keys
                                  : i === 1
                                    ? [{ value: "", label: "无" }, ...aliases]
                                    : options
                              }
                              value={draft[k] ?? ""}
                              change={(v) =>
                                change({ ...draft, [k]: v || undefined })
                              }
                            />
                          </div>
                        ))}
                      </div>
                    )}
                    {info.reader &&
                      link("API 地址", "/api/public/links/" + info.reader)}
                  </>
                )}
                <div className="flex gap-2 flex-wrap">
                  {info.slug && (
                    <>
                      <Button
                        variant="destructive"
                        onClick={() => ask("revoke")}
                        disabled={busy}
                      >
                        撤销分享
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => ask("rotate")}
                        disabled={busy}
                      >
                        重置链接
                      </Button>
                    </>
                  )}
                  <Button
                    className="ml-auto"
                    variant="outline"
                    onClick={() => toggle(false)}
                  >
                    取消
                  </Button>
                  <Button
                    disabled={
                      busy ||
                      !fields.length ||
                      (draft.api === "map" && (!draft.key || !draft.value))
                    }
                    onClick={() => save()}
                  >
                    保存
                  </Button>
                </div>
              </>
            )
          )}
          {confirming && (
            <Dialog
              open
              onOpenChange={(v) => {
                if (!v) ask(undefined);
              }}
            >
              <DialogContent>
                <DialogTitle>
                  {confirming === "rotate" ? "重置分享链接？" : "撤销分享？"}
                </DialogTitle>
                <p>当前分享链接和只读 API 地址将立即失效。</p>
                <div className="flex gap-2 justify-end">
                  <Button variant="outline" onClick={() => ask(undefined)}>
                    取消
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() =>
                      save(confirming === "revoke", confirming === "rotate")
                    }
                  >
                    确认
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          )}
          <span role="status">{notice}</span>
        </DialogContent>
      </Dialog>
    </>
  );
}
