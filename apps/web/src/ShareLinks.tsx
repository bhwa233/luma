import { useEffect, useState } from "react";
import { type Resource } from "@luma/contracts";
import {
  Copy,
  Ellipsis,
  Link2,
  LockKeyhole,
  Plus,
  ArrowLeft,
  CheckSquare,
  Square,
} from "lucide-react";
import { api } from "./sync";
import { prefix } from "./spaces";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { BoardSelect } from "./BoardSelect";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";

const modes = { read: "仅查看", edit: "可编辑", full: "完全编辑" };
type Mode = keyof typeof modes;
type Link = {
  id: string;
  slug: string;
  version: number;
  name: string;
  mode: Mode;
  snapshot: boolean;
  view?: string;
  expires: number | null;
  protected: boolean;
  visits: number;
  last: number;
  created: number;
  log?: number[];
  paused: boolean;
};
type Legacy = {
  id: string;
  slug: string;
  mode: Mode | "directory" | "classic";
  map?: string;
};
const target = ({ slug, version }: Link) => ({ slug, version });
const url = (slug: string) => location.origin + "/s/links/g-" + slug;
const stamp = (ms: number) => new Date(ms).toLocaleString();
const state = (l: Link) =>
  l.expires && l.expires <= Date.now()
    ? "已过期"
    : l.paused
      ? "已暂停"
      : "生效中";
const owner = <T,>(body: object) => api<T>("directory", "POST", body);
type Props = { items: Resource[]; item?: Resource; synced: boolean };
export function ShareLinks({ items, item, synced }: Props) {
  const [links, set] = useState<Link[]>([]),
    [old, legacy] = useState<Legacy[]>([]),
    [msg, say] = useState(""),
    [busy, wait] = useState(false);
  const [form, edit] = useState<{ resource: Resource; link?: Link }>(),
    [query, search] = useState(""),
    [mode, filter] = useState(""),
    [status, show] = useState(""),
    [selected, pick] = useState<Link[]>([]),
    [log, inspect] = useState("");
  const resources = new Map(items.map((i) => [i.id, i]));
  if (item) resources.set(item.id, item);
  function title(id: string) {
    return resources.get(id)?.title || "未命名";
  }
  async function refresh() {
    const [data, classic] = await Promise.all([
      owner<{ links: Link[]; legacy: Legacy[] }>({
        action: "list_public_links",
        id: item?.id,
      }),
      api<{ resource: string; slug: string }[]>("share-inventory"),
    ]);
    set(data.links.sort((a, b) => b.created - a.created));
    legacy([
      ...data.legacy,
      ...classic
        .map(({ resource, slug }) => {
          const [id, map] = resource.split(".map.");
          return { id, map, slug, mode: "classic" as const };
        })
        .filter((l) => !item || l.id === item.id),
    ]);
    pick([]);
  }
  useEffect(() => {
    void refresh().catch(() => say("链接加载失败，请刷新重试"));
  }, [item?.id]);
  async function copy(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      say("链接已复制");
    } catch {
      say("请手动复制 " + address);
    }
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    say("");
    try {
      await fn();
      edit(undefined);
      await refresh();
    } catch (e) {
      say(
        "操作未完成，请检查同步状态、分享范围和版本后刷新重试。" +
          (e instanceof Error ? e.message : ""),
      );
    } finally {
      wait(false);
    }
  }
  async function change(
    resource: Resource,
    operation: object,
    autoCopy = false,
  ) {
    const res = await owner<{ slug: string }>({
      action: "manage_public_link",
      id: resource.id,
      expectedRevision: resource.revision,
      mutationId: crypto.randomUUID(),
      operation,
    });
    if (autoCopy) await copy(url(res.slug));
    else say("链接已更新");
  }
  function revoke(list: Link[]) {
    if (!confirm("撤销 " + list.length + " 条链接？原地址将永久失效。")) return;
    void run(async () => {
      await owner({
        action: "revoke_public_links",
        targets: list.map(target),
        mutationId: crypto.randomUUID(),
      });
      say("已撤销");
    });
  }
  const matches = (text: string) =>
    text.toLowerCase().includes(query.trim().toLowerCase());
  const visible = links.filter(
    (l) =>
      (!mode || mode === l.mode) &&
      (!status || state(l) === status) &&
      matches([title(l.id), l.name, url(l.slug)].join(" ")),
  );
  const notice = msg && (
    <p role="status" className="text-xs break-all text-muted-foreground">
      {msg}
    </p>
  );
  if (form)
    return (
      <>
        <LinkForm
          {...form}
          busy={busy}
          synced={synced}
          close={() => {
            edit(undefined);
            say("");
          }}
          save={(options) =>
            run(() =>
              change(
                form.resource,
                {
                  op: form.link ? "update" : "create",
                  target: form.link && target(form.link),
                  options,
                },
                !form.link,
              ),
            )
          }
        />
        {notice}
      </>
    );
  return (
    <div className="space-y-3 text-sm min-w-0">
      <div className="flex gap-2 items-center">
        <strong className="truncate">
          {item ? item.title : "工作区分享链接"}
        </strong>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          disabled={busy}
          onClick={() => run(async () => {})}
        >
          刷新
        </Button>
        {item && (
          <Button
            size="sm"
            onClick={() => {
              say("");
              edit({ resource: item });
            }}
          >
            <Plus />
            新建链接
          </Button>
        )}
      </div>
      {!item && (
        <div className="flex gap-2 flex-wrap">
          <Input
            className="min-w-36 flex-1"
            placeholder="搜索资源、链接名称或地址"
            value={query}
            onChange={(e) => {
              pick([]);
              search(e.target.value);
            }}
          />
          <BoardSelect
            label="权限"
            value={mode || "any"}
            change={(v) => {
              pick([]);
              filter(v === "any" ? "" : v);
            }}
            options={[
              { value: "any", label: "全部权限" },
              ...Object.entries(modes).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />
          <BoardSelect
            label="状态"
            value={status || "全部状态"}
            change={(v) => {
              pick([]);
              show(v === "全部状态" ? "" : v);
            }}
            options={["全部状态", "生效中", "已暂停", "已过期"].map(
              (value) => ({ value, label: value }),
            )}
          />
        </div>
      )}
      {!!selected.length && (
        <div className="flex items-center gap-2 text-xs">
          已选 {selected.length} 项
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => revoke(selected)}
          >
            批量撤销
          </Button>
          <Button variant="ghost" size="sm" onClick={() => pick([])}>
            取消选择
          </Button>
        </div>
      )}
      {notice}
      <div className="divide-y divide-border rounded-lg border border-border">
        {visible.map((l) => {
          const r = resources.get(l.id),
            active = state(l) === "生效中",
            checked = selected.includes(l);
          const label = l.name || title(l.id);
          const scope =
            l.view && r?.kind === "table"
              ? r.views?.find((v) => v.id === l.view)?.title || "当前视图"
              : r?.kind === "table"
                ? "整张表"
                : "正文";
          function action(op: string) {
            if (
              !r ||
              (op === "rotate" && !confirm("重置后旧地址会立即失效，继续？"))
            )
              return;
            void run(() =>
              change(r, { op, target: target(l) }, op === "rotate"),
            );
          }
          return (
            <div className="p-2.5 hover:bg-muted/40" key={l.slug}>
              <div className="flex items-center gap-1">
                {!item && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={"选择 " + label}
                    aria-pressed={checked}
                    disabled={!checked && selected.length >= 100}
                    onClick={() =>
                      pick(
                        checked
                          ? selected.filter((x) => x !== l)
                          : [...selected, l],
                      )
                    }
                  >
                    {checked ? <CheckSquare /> : <Square />}
                  </Button>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium">
                      {!item && l.name ? title(l.id) + " · " : ""}
                      {label}
                    </span>
                    <span className="text-xs bg-muted rounded px-1 shrink-0">
                      {modes[l.mode]}
                    </span>
                    {l.protected && <LockKeyhole size={12} />}
                  </div>
                  <div
                    className="text-xs text-muted-foreground mt-1 break-words"
                    title={url(l.slug)}
                  >
                    …{l.slug.slice(-6)} · {scope} ·{" "}
                    {l.snapshot ? "固定快照" : "最新内容"} ·{" "}
                    {active
                      ? l.expires
                        ? new Date(l.expires).toLocaleDateString() + " 到期"
                        : "永久有效"
                      : state(l)}{" "}
                    · {l.visits} 次访问
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!active}
                  aria-label={"复制 " + label}
                  onClick={() => copy(url(l.slug))}
                >
                  <Copy />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        aria-label={"管理 " + label}
                      />
                    }
                  >
                    <Ellipsis />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      disabled={!active}
                      onClick={() =>
                        window.open(
                          url(l.slug),
                          "_blank",
                          "noopener,noreferrer",
                        )
                      }
                    >
                      访客预览
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!r}
                      onClick={() => r && edit({ resource: r, link: l })}
                    >
                      修改
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => inspect(log === l.slug ? "" : l.slug)}
                    >
                      访问记录
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!r}
                      onClick={() => action(l.paused ? "resume" : "pause")}
                    >
                      {l.paused ? "恢复" : "暂停"}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!r}
                      onClick={() => action("rotate")}
                    >
                      重置并复制
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-destructive"
                      onClick={() => revoke([l])}
                    >
                      撤销
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {log === l.slug && (
                <div className="p-2 text-xs text-muted-foreground">
                  创建于 {stamp(l.created)} · 最近 20 次打开
                  {l.log?.map((ms, i) => (
                    <div key={i}>{stamp(ms)}</div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {!visible.length && (
          <p className="p-4 text-center text-xs text-muted-foreground">
            {item ? "尚未创建独立链接" : "没有匹配的独立链接"}
          </p>
        )}
      </div>
      {!status &&
        old
          .filter(
            (l) =>
              matches(title(l.id) + " " + l.slug) &&
              (!mode ||
                mode === l.mode ||
                (l.mode === "classic" && mode === "read")),
          )
          .map((l) => {
            const address =
              location.origin +
              (l.mode === "classic" ? "/s/" : "/s/links/") +
              l.slug;
            return (
              <div
                key={l.slug}
                className="flex items-center gap-1 text-xs text-muted-foreground"
              >
                <a
                  className="flex-1 truncate underline"
                  target="_blank"
                  rel="noreferrer"
                  href={address}
                >
                  {title(l.id)} ·{" "}
                  {l.map
                    ? "地图"
                    : l.mode === "classic"
                      ? "原只读分享"
                      : l.mode === "directory"
                        ? "关联清单"
                        : modes[l.mode]}{" "}
                  · …{l.slug.slice(-6)}
                </a>
                在原分享设置中管理
                <Button variant="ghost" size="sm" onClick={() => copy(address)}>
                  <Copy />
                </Button>
              </div>
            );
          })}
    </div>
  );
}

function LinkForm({
  resource: r,
  link: l,
  busy,
  synced,
  close,
  save,
}: {
  resource: Resource;
  link?: Link;
  busy: boolean;
  synced: boolean;
  close: () => void;
  save: (options: object) => void;
}) {
  const table = r.kind === "table";
  const views = table
    ? (r.views ?? [{ id: "default", title: "默认视图", layout: "grid" }])
    : [];
  const current =
    views.find(
      (v) => v.id === localStorage.getItem(prefix + "table-view:" + r.id),
    ) ?? views[0];
  const grid =
    current && (!current.layout || current.layout === "grid")
      ? current
      : undefined;
  const [name, rename] = useState(l?.name ?? ""),
    [mode, choose] = useState<Mode>(l?.mode ?? "read"),
    [view, scope] = useState(l ? l.view : grid?.id),
    [snapshot, freeze] = useState(l?.snapshot ?? false);
  const [secure, protect] = useState(l?.protected ?? false),
    [password, secret] = useState(""),
    [expiry, expire] = useState(l?.expires ? "自定义" : "永久有效"),
    [date, custom] = useState(
      l?.expires
        ? new Date(l.expires - new Date(l.expires).getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 16)
        : "",
    );
  const expires =
    expiry === "自定义"
      ? new Date(date).getTime()
      : expiry === "永久有效"
        ? null
        : Date.now() + parseInt(expiry) * 86400000;
  function group(label: string, choices: [string, boolean, () => void][]) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-20 text-xs">{label}</span>
        <div className="flex flex-1 rounded-lg p-1 bg-muted min-w-52">
          {choices.map(([title, on, click]) => (
            <Button
              key={title}
              className="flex-1 min-w-0 truncate"
              size="sm"
              variant={on ? "outline" : "ghost"}
              aria-pressed={on}
              onClick={click}
            >
              {title}
            </Button>
          ))}
        </div>
      </div>
    );
  }
  const valid =
    (!secure || password.length >= 6 || (!password && l?.protected)) &&
    (expires === null || expires > Date.now());
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" onClick={close}>
          <ArrowLeft />
          返回
        </Button>
        <strong>
          {l ? "修改链接" : "新建链接"} · {r.title}
        </strong>
      </div>
      <Input
        maxLength={64}
        aria-label="链接名称"
        placeholder="链接名称（可选）"
        value={name}
        onChange={(e) => rename(e.target.value)}
      />
      {!l &&
        group("分享方式", [
          ["最新内容", !snapshot, () => freeze(false)],
          [
            "固定快照",
            snapshot,
            () => {
              freeze(true);
              choose("read");
            },
          ],
        ])}
      {table &&
        !l &&
        grid &&
        group("分享范围", [
          ["整张表", !view, () => scope(undefined)],
          [
            "当前视图",
            !!view,
            () => {
              scope(grid.id);
              choose("read");
            },
          ],
        ])}
      {!snapshot &&
        group(
          "访问权限",
          (Object.keys(modes) as Mode[])
            .filter(
              (m) =>
                m === "read" ||
                (m === "edit" &&
                  (table || (r.kind === "note" && !r.pageStyle?.locked))) ||
                (m === "full" && table && !view),
            )
            .map((m) => [modes[m], mode === m, () => choose(m)]),
        )}
      <p className="text-xs text-muted-foreground">
        {snapshot ? "只读，内容固定在创建时。" : "打开时显示最新已同步内容。"}
        {table
          ? view
            ? "仅分享视图「" +
              (views.find((v) => v.id === view)?.title ?? "默认视图") +
              "」的可见普通字段和匹配记录。修改视图配置后需重新创建链接。"
            : "整张表包含隐藏的普通字段和所有记录。"
          : "仅分享普通文字段落、标题和代码，不含附件与嵌入内容。"}
        {mode !== "read" &&
          (table
            ? "访客无需登录即可修改、新增和删除整条记录。"
            : "访客无需登录即可修改正文。")}
        {mode === "full" && "还可调整字段和视图。"}
      </p>
      <label className="flex justify-between items-center text-xs">
        访问密码
        <Switch checked={secure} onCheckedChange={protect} />
      </label>
      {secure && (
        <Input
          type="password"
          autoComplete="new-password"
          placeholder={l?.protected ? "留空保留原密码" : "至少 6 位密码"}
          maxLength={128}
          value={password}
          onChange={(e) => secret(e.target.value)}
        />
      )}
      <div className="flex gap-2 items-center text-xs flex-wrap">
        有效期
        <BoardSelect
          label="有效期"
          value={expiry}
          change={expire}
          options={["永久有效", "1 天", "7 天", "30 天", "自定义"].map(
            (value) => ({ value, label: value }),
          )}
        />
        {expiry === "自定义" && (
          <Input
            type="datetime-local"
            value={date}
            onChange={(e) => custom(e.target.value)}
          />
        )}
      </div>
      {!synced && <p className="text-xs">请等待云端同步完成</p>}
      <div className="flex gap-2 justify-end border-t border-border pt-3">
        <Button variant="outline" onClick={close}>
          取消
        </Button>
        <Button
          disabled={!synced || busy || !valid}
          onClick={() =>
            save({
              name,
              mode,
              snapshot,
              view,
              expires,
              password: secure ? password || undefined : null,
            })
          }
        >
          <Link2 />
          {l ? "保存修改" : "创建并复制链接"}
        </Button>
      </div>
    </div>
  );
}
