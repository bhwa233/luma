import { FieldSelect } from "./BoardSelect";
import { useContext, useState } from "react";
import { useEditorState, type NodeViewProps } from "@tiptap/react";
import { changeReminder, widgetSchema } from "@luma/contracts";
import { Workspace } from "./References";
import { widgetNames } from "./NoteWidget";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { tr } from "./i18n";
import katex from "katex";
import "katex/dist/katex.min.css";

function Contents({ editor }: Pick<NodeViewProps, "editor">) {
  const entries = useEditorState({
    editor,
    selector: ({ editor }) => {
      const list: { pos: number; level: number; title: string }[] = [];
      editor.state.doc.descendants((n, pos) => {
        if (n.type.name === "heading" && n.textContent)
          list.push({ pos, level: n.attrs.level, title: n.textContent });
      });
      return list;
    },
  });
  return (
    <nav className="border-l pl-3 grid" aria-label={tr("正文目录")}>
      {!entries.length && tr("添加标题后自动生成目录")}
      {entries.map(({ pos, level, title }) => (
        <Button
          variant="ghost"
          className="justify-start truncate"
          style={{ paddingLeft: level * 12 }}
          key={pos}
          onClick={() => {
            const el = editor.view.nodeDOM(pos);
            if (el instanceof HTMLElement)
              el.scrollIntoView({ block: "center" });
          }}
        >
          {title}
        </Button>
      ))}
    </nav>
  );
}
function localTime(d: number) {
  const date = new Date(d);
  return new Date(d - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export default function WidgetPanel({
  editor,
  node,
  updateAttributes,
  deleteNode,
}: NodeViewProps) {
  const { items, save } = useContext(Workspace);
  const note = items.find((n) => n.id === editor.view.dom.dataset.note);
  const flows =
    note?.workflows?.filter((f) => f.enabled && f.live?.trigger === "manual") ??
    [];
  const data = widgetSchema.safeParse(node.attrs.widget).data;
  const kind = node.attrs.widget?.kind as keyof typeof widgetNames;
  const [edit, set] = useState(false);
  const [loaded, load] = useState(false);
  const [error, fail] = useState("");
  const [message, report] = useState("");
  if (!Object.hasOwn(widgetNames, kind)) return null;
  if (kind === "toc") return <Contents editor={editor} />;
  const title = tr(widgetNames[kind]);
  if ((!data || edit) && editor.isEditable)
    return (
      <form
        className="note-widget grid gap-2 p-3 border rounded-xl text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const fields = Object.fromEntries(new FormData(e.currentTarget));
          const result = widgetSchema.safeParse({
            kind,
            ...fields,
            ...(kind === "date"
              ? { due: new Date(String(fields.due)).getTime() }
              : {}),
          });
          if (!result.success) return fail(tr("请检查输入内容"));
          if (result.data.kind === "math")
            try {
              katex.renderToString(result.data.latex, {
                trust: false,
                maxExpand: 300,
                maxSize: 20,
              });
            } catch {
              return fail(tr("公式语法错误"));
            }
          updateAttributes({ widget: result.data });
          set(false);
          load(false);
          fail("");
          report("");
        }}
      >
        <strong>{title}</strong>
        {kind === "math" ? (
          <Input
            name="latex"
            aria-label="LaTeX"
            placeholder="LaTeX"
            defaultValue={data?.kind === "math" ? data.latex : ""}
            required
            maxLength={4000}
          />
        ) : (
          <Input
            name="title"
            aria-label={tr("显示名称")}
            placeholder={tr("显示名称")}
            defaultValue={data && "title" in data ? data.title : ""}
            required
            maxLength={500}
          />
        )}
        {(kind === "bookmark" || kind === "embed") && (
          <Input
            name="url"
            aria-label="URL"
            placeholder="https://"
            type="url"
            required
            defaultValue={data && "url" in data ? data.url : ""}
          />
        )}
        {kind === "date" && (
          <Input
            name="due"
            aria-label={tr("提醒时间")}
            type="datetime-local"
            required
            defaultValue={localTime(
              data?.kind === "date" ? data.due : Date.now() + 3600000,
            )}
          />
        )}
        {kind === "button" &&
          (flows.length ? (
            <FieldSelect
              name="flow"
              aria-label={tr("手动运行")}
              defaultValue={data?.kind === "button" ? data.flow : undefined}
            >
              {flows.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.live?.name}
                </option>
              ))}
            </FieldSelect>
          ) : (
            <p>{tr("请先为此页面发布手动自动化")}</p>
          ))}
        {error && <p role="alert">{error}</p>}
        <div className="flex gap-2">
          <Button
            type="submit"
            size="sm"
            disabled={kind === "button" && !flows.length}
          >
            {tr("保存")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => (data ? set(false) : deleteNode())}
          >
            {tr("取消")}
          </Button>
        </div>
      </form>
    );
  if (!data || data.kind === "toc") return null;
  return (
    <div className="p-3 rounded-xl border text-sm">
      <div className="flex gap-2 items-center">
        <div className="min-w-0 flex-1">
          {data.kind === "math" && (
            <div
              className="overflow-x-auto"
              dangerouslySetInnerHTML={{
                __html: katex.renderToString(data.latex, {
                  trust: false,
                  throwOnError: false,
                  displayMode: true,
                  maxExpand: 300,
                  maxSize: 20,
                }),
              }}
            />
          )}
          {"url" in data && (
            <a
              href={data.url}
              target="_blank"
              rel="noopener noreferrer"
              className="grid"
            >
              <strong>{data.title} ↗</strong>
              <small className="truncate">{data.url}</small>
            </a>
          )}
          {data.kind === "date" && (
            <>
              {data.title} · {new Date(data.due).toLocaleString()}{" "}
              {note && editor.isEditable && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={note.reminders?.some(
                    (m) =>
                      !m.cancelled &&
                      m.due === data.due &&
                      m.title === data.title,
                  )}
                  onClick={() => {
                    const reminders = changeReminder(
                      note,
                      { action: "create", title: data.title, due: data.due },
                      crypto.randomUUID(),
                    );
                    save(
                      { ...note, reminders },
                      { op: "command", label: tr("添加提醒") },
                    );
                    report(tr("已添加独立提醒，可在收件箱管理"));
                  }}
                >
                  {tr("添加提醒")}
                </Button>
              )}
            </>
          )}
          {data.kind === "button" && (
            <Button
              disabled={
                !flows.some((f) => f.id === data.flow) || !editor.isEditable
              }
              onClick={() => {
                if (note && confirm(tr("确认运行自动化？"))) {
                  save(note, {
                    op: "command",
                    label: tr("手动运行"),
                    runFlow: data.flow,
                  });
                  report(tr("请查看运行记录"));
                }
              }}
            >
              {data.title}
            </Button>
          )}
        </div>
        {data.kind === "embed" && (
          <Button size="sm" variant="outline" onClick={() => load(!loaded)}>
            {tr(loaded ? "收起" : "加载网页")}
          </Button>
        )}
        {editor.isEditable && (
          <Button size="sm" variant="ghost" onClick={() => set(true)}>
            {tr("编辑")}
          </Button>
        )}
      </div>
      {message && <small>{message}</small>}
      {data.kind === "embed" && loaded && (
        <iframe
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          className="mt-3 w-full h-96"
          title={data.title}
          src={data.url}
        />
      )}
    </div>
  );
}
