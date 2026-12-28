import { useContext, useEffect, useState } from "react";
import {
  primaryField,
  cellText,
  changeReminder,
  remindersOf,
  type Resource,
  type ResourcePatch,
} from "@luma/contracts";
import { Archive, Bell, Clock3, Plus, X, MailOpen, Mail } from "lucide-react";
import { Workspace } from "./References";
import { tr, locale } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Picker } from "./TableControls";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { prefix, online } from "./spaces";
import Channels from "./Channels";

const tabs = ["未读", "全部", "待提醒", "已归档"];
const format = (t: number) =>
  new Date(t - new Date(t).getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
export default function Inbox({
  batch,
}: {
  batch: (
    items: Resource[],
    patch: ResourcePatch,
    label: string,
  ) => Promise<boolean>;
}) {
  const { items, open, save, ready } = useContext(Workspace);
  const [busy, wait] = useState(false);
  const [tab, select] = useState(0),
    [now, refresh] = useState(Date.now),
    [adding, show] = useState(false),
    [message, set] = useState(""),
    [target, pick] = useState(""),
    [record, choose] = useState(""),
    [due, when] = useState(""),
    [error, warn] = useState("");
  useEffect(() => {
    const update = () => refresh(Date.now());
    const timer = setInterval(update, 5000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);
  const source = items.find((v) => v.id === target) ?? items[0];
  const rows = items
    .flatMap((r) => remindersOf(r).map((m) => ({ r, m })))
    .sort((a, b) => (tab === 2 ? 1 : -1) * (a.m.due - b.m.due));
  const unread = rows.filter(({ m }) => !m.archived && !m.read && m.due <= now);
  const list =
    tab === 0
      ? unread
      : rows.filter(({ m }) =>
          tab === 3
            ? m.archived
            : !m.archived && (tab === 2 ? m.due > now : m.due <= now),
        );
  const date = (time: number) => new Date(time).toLocaleDateString(locale);
  function change(r: Resource, patch: Parameters<typeof changeReminder>[1]) {
    save(
      { ...r, reminders: changeReminder(r, patch, crypto.randomUUID()) },
      { op: "command", label: tr("更新提醒") },
    );
    refresh(Date.now());
  }
  return (
    <section className="max-w-4xl mx-auto px-5 py-8 sm:px-12 pb-28">
      <div className="flex items-center gap-2 flex-wrap mb-5">
        <h1 className="text-2xl font-semibold mr-auto">{tr("收件箱")}</h1>
        <Button
          size="sm"
          variant="ghost"
          disabled={!unread.length || !ready || busy}
          onClick={async () => {
            if (busy) return;
            wait(true);
            warn("");
            try {
              if (
                !(await batch(
                  [...new Set(unread.map((v) => v.r))],
                  { readThrough: now },
                  tr("全部已读"),
                ))
              )
                warn(tr("请稍后重试"));
            } finally {
              wait(false);
            }
          }}
        >
          <MailOpen />
          {tr("全部已读")}
        </Button>
        <Button
          size="sm"
          disabled={!source || !ready}
          onClick={() => {
            set("");
            choose("");
            pick(sessionStorage.getItem(prefix + "last-page") ?? "");
            when(format(Date.now() + 3600000));
            show(true);
          }}
        >
          <Plus />
          {tr("新建提醒")}
        </Button>
      </div>
      {online && <Channels />}
      {error && <p role="alert">{error}</p>}
      <div className="flex border-b border-border gap-2 mb-6">
        {tabs.map((t, i) => (
          <Button
            key={t}
            variant="ghost"
            aria-pressed={tab === i}
            className="rounded-none aria-pressed:border-b-2 aria-pressed:border-current px-2"
            onClick={() => select(i)}
          >
            {tr(t)}
            {!i && unread.length ? " " + unread.length : ""}
          </Button>
        ))}
      </div>
      {!list.length && (
        <p className="py-20 text-center text-muted-foreground">
          {tr("暂无内容")}
        </p>
      )}
      {list.map(({ r, m }, i) => {
        const act = (action: "archive" | "read" | "unread" | "cancel") =>
          change(r, { action, id: m.id });
        return (
          <div key={r.id + ":" + m.id}>
            {(!i || date(list[i - 1].m.due) !== date(m.due)) && (
              <h2 className="text-xs mt-6 mb-2 text-muted-foreground">
                {date(m.due)}
              </h2>
            )}
            <div className="flex items-center py-3 border-b border-border gap-1">
              <Button
                variant="ghost"
                className="h-auto justify-start min-w-0 flex-1 text-left"
                onClick={() => {
                  if (!m.read && m.due <= now) act("read");
                  if (m.row)
                    sessionStorage.setItem(
                      prefix + "reminder-row:" + r.id,
                      m.row,
                    );
                  open(r);
                }}
              >
                <Bell
                  className={
                    m.read ? "text-muted-foreground" : "text-[var(--blue)]"
                  }
                />
                <span className="min-w-0">
                  <span className="block truncate">{m.title}</span>
                  <small className="text-muted-foreground block truncate">
                    {r.title} ·{" "}
                    {new Date(m.due).toLocaleTimeString(locale, {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </small>
                </span>
              </Button>
              {tab !== 2 && !m.archived && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!ready || busy}
                  title={tr(m.read ? "标为未读" : "标为已读")}
                  onClick={() => act(m.read ? "unread" : "read")}
                >
                  {m.read ? <Mail /> : <MailOpen />}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={!ready || busy}
                title={tr("一小时后提醒")}
                onClick={() =>
                  change(r, {
                    action: "snooze",
                    id: m.id,
                    due: Date.now() + 3600000,
                  })
                }
              >
                <Clock3 />
              </Button>
              {tab === 2 || tab === 3 ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!ready || busy}
                  title={tr("取消提醒")}
                  onClick={() => act("cancel")}
                >
                  <X />
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!ready || busy}
                  title={tr("归档")}
                  onClick={() => act("archive")}
                >
                  <Archive />
                </Button>
              )}
            </div>
          </div>
        );
      })}
      <Dialog open={adding} onOpenChange={show}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto grid-cols-1">
          <DialogTitle>{tr("新建提醒")}</DialogTitle>
          {source && (
            <form
              className="grid min-w-0 grid-cols-1 gap-4 [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
              onSubmit={(e) => {
                e.preventDefault();
                if (!message.trim() || !Number.isFinite(Date.parse(due)))
                  return;
                change(source, {
                  action: "create",
                  title: message,
                  due: Date.parse(due),
                  row: record || undefined,
                });
                select(Date.parse(due) > Date.now() ? 2 : 0);
                show(false);
              }}
            >
              <Input
                required
                maxLength={500}
                placeholder={tr("提醒内容")}
                value={message}
                onChange={(e) => set(e.target.value)}
              />
              <Picker
                label={tr("来源")}
                value={source.id}
                options={items.map((v) => ({
                  value: v.id,
                  label: v.title || tr("未命名"),
                }))}
                change={(id) => {
                  pick(id);
                  choose("");
                }}
              />
              {source.kind === "table" && (
                <Picker
                  label={tr("关联记录")}
                  value={record}
                  change={choose}
                  options={[
                    { value: "", label: tr("无") },
                    ...source.rows.map((r) => ({
                      value: r.id,
                      label:
                        cellText(
                          primaryField(source),
                          r.cells[primaryField(source).id] ?? "",
                        ) || tr("未命名记录"),
                    })),
                  ]}
                />
              )}
              <Input
                type="datetime-local"
                aria-label={tr("提醒时间")}
                required
                value={due}
                onChange={(e) => when(e.target.value)}
              />
              <Button type="submit" disabled={!message.trim()}>
                {tr("保存")}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
