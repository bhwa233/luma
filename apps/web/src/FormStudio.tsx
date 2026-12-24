import { ConfirmChange } from "./ConfirmChange";
import { useEffect, useRef, useState } from "react";
import {
  formDefinition,
  publishedForm,
  formSchema,
  formValues,
  type FormConfig,
  type PublicForm,
  type TableView,
  type SheetResource,
} from "@luma/contracts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogTitle, DialogContent } from "./ui/dialog";
import { Picker } from "./TableControls";
import { tr } from "./i18n";
import { api } from "./sync";
import { online } from "./spaces";
import { GripVertical, Eye, EyeOff, Copy } from "lucide-react";
type Published = { form: PublicForm; version: string; siteKey?: string };
type Link = {
  version: string;
  state: "published" | "revoked" | "paused";
  token?: string;
  total?: number;
};
function challenge() {
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
  script.async = true;
  document.head.appendChild(script);
  return () => {
    script.remove();
  };
}
export function Answer({ data, token }: { data: Published; token?: string }) {
  const { form, version, siteKey } = data;
  const [values, set] = useState<Record<string, string>>({}),
    [files, attach] = useState<Record<string, File>>({}),
    [busy, wait] = useState(false),
    [done, sent] = useState(false),
    [error, warn] = useState("");
  const [request] = useState(() => crypto.randomUUID());
  useEffect(() => {
    if (siteKey && token) return challenge();
  }, [siteKey, token]);
  if (done)
    return (
      <p role="status" className="form-complete text-center py-16">
        {form.success || tr("提交成功")}
      </p>
    );
  return (
    <form
      className="answer-fields grid gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        wait(true);
        warn("");
        try {
          formValues(form, {
            ...values,
            ...Object.fromEntries(Object.keys(files).map((id) => [id, "1"])),
          });
          if (token) {
            const parts: Record<string, unknown> = {};
            for (const [id, file] of Object.entries(files)) {
              if (file.size > 2 * 1024 * 1024) throw Error();
              const { base64 } = await import("@luma/contracts/migration");
              parts[id] = {
                name: file.name,
                type: file.type,
                data: base64(new Uint8Array(await file.arrayBuffer())),
              };
            }
            await api("forms/public/" + token, "POST", {
              values,
              files: parts,
              request,
              version,
              website: data.get("website"),
              challenge: data.get("cf-turnstile-response") || undefined,
            });
          }
          sent(true);
        } catch {
          warn(tr("请检查必填项、附件大小和表单状态"));
        } finally {
          wait(false);
        }
      }}
    >
      <h1 className="text-2xl font-semibold">{form.title}</h1>
      <p className="whitespace-pre-wrap text-muted-foreground">
        {form.description}
      </p>
      <input
        name="website"
        className="hidden"
        autoComplete="off"
        tabIndex={-1}
      />
      {form.fields
        .filter((f) => !f.hidden)
        .map((f) => {
          const v = values[f.id] ?? f.value;
          function change(value: string) {
            set((prev) => ({ ...prev, [f.id]: value }));
          }
          return (
            <div key={f.id} className="grid gap-1">
              <strong>
                {f.title}
                {f.required ? " *" : ""}
              </strong>
              <small>{f.hint}</small>
              {f.type === "choice" ? (
                <Picker
                  label={f.title}
                  value={v}
                  options={[
                    { label: tr("请选择"), value: "" },
                    ...(f.options ?? []).map((x) => ({ label: x, value: x })),
                  ]}
                  change={change}
                />
              ) : f.type === "multi" ? (
                <div className="flex flex-wrap gap-2">
                  {f.options?.map((x) => (
                    <Button
                      key={x}
                      type="button"
                      variant="outline"
                      aria-pressed={v.split("，").includes(x)}
                      className="aria-pressed:bg-muted"
                      onClick={() => {
                        const a = new Set(v.split("，").filter(Boolean));
                        if (a.has(x)) a.delete(x);
                        else a.add(x);
                        change([...a].join("，"));
                      }}
                    >
                      {x}
                    </Button>
                  ))}
                </div>
              ) : f.type === "attachment" ? (
                <>
                  <small>{tr("支持 JPG、PNG、PDF，单个文件不超过 2 MB")}</small>
                  <Input
                    aria-label={f.title}
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    required={f.required}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      const next = { ...files };
                      if (
                        file &&
                        (file.size > 2 * 1024 * 1024 ||
                          ![
                            "image/jpeg",
                            "image/png",
                            "application/pdf",
                          ].includes(file.type))
                      ) {
                        e.target.value = "";
                        delete next[f.id];
                        attach(next);
                        warn(tr("支持 JPG、PNG、PDF，单个文件不超过 2 MB"));
                        return;
                      }
                      warn("");
                      if (file) next[f.id] = file;
                      else delete next[f.id];
                      attach(next);
                    }}
                  />
                </>
              ) : f.type === "check" ? (
                <Input
                  plain
                  type="checkbox"
                  aria-label={f.title}
                  required={f.required}
                  checked={v === "1"}
                  onChange={(e) => change(e.target.checked ? "1" : "")}
                />
              ) : f.multiline ? (
                <textarea
                  className="border border-border rounded-lg p-2"
                  aria-label={f.title}
                  required={f.required}
                  value={v}
                  onChange={(e) => change(e.target.value)}
                />
              ) : (
                <Input
                  aria-label={f.title}
                  type={
                    f.type === "date" || f.type === "url" || f.type === "number"
                      ? f.type
                      : "text"
                  }
                  step="any"
                  required={f.required}
                  maxLength={50000}
                  value={v}
                  onChange={(e) => change(e.target.value)}
                />
              )}
            </div>
          );
        })}
      {siteKey && <div className="cf-turnstile" data-sitekey={siteKey} />}
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>
        {form.submit || tr("提交记录")}
      </Button>
    </form>
  );
}
export function Respond({ token }: { token: string }) {
  const [data, set] = useState<Published>(),
    [error, fail] = useState(false);
  useEffect(() => {
    api<Published>("forms/public/" + token)
      .then(set)
      .catch(() => fail(true));
  }, [token]);
  return (
    <main className="public-answer h-dvh">
      <div className="max-w-lg mx-auto p-6 py-12">
        {error ? (
          <p className="form-closed" role="alert">
            {tr("表单已关闭或链接失效")}
          </p>
        ) : data ? (
          <Answer data={data} token={token} />
        ) : (
          tr("加载中…")
        )}
      </div>
    </main>
  );
}
export function FormStudio({
  table,
  view,
  save,
}: {
  table: SheetResource;
  view: TableView;
  save: (v: TableView) => void;
}) {
  const [open, show] = useState(false),
    [preview, see] = useState(false),
    [error, warn] = useState(""),
    [link, setLink] = useState<Link>();
  const base = formDefinition(table, { ...view, form: undefined });
  const defaults = base.fields.map(({ id, required, hidden, hint, value }) => ({
    id,
    required,
    hidden,
    hint,
    value,
  }));
  const initial = () => {
    const config = view.form ?? {
      title: view.title,
      submit: "",
      description: "",
      success: "",
      fields: defaults,
    };
    return {
      ...config,
      fields: [
        ...config.fields.filter((f) => defaults.some((x) => x.id === f.id)),
        ...defaults
          .filter((x) => !config.fields.some((f) => x.id === f.id))
          .map((f) => ({ ...f, hidden: true })),
      ],
    };
  };
  const [draft, edit] = useState<FormConfig>(initial);
  const [discard, askDiscard] = useState(false);
  const [dirty, mark] = useState(false);
  function patch(p: Partial<FormConfig>) {
    edit({ ...draft, ...p });
    mark(true);
    warn("");
  }
  const ids = { id: table.id, viewId: view.id };
  async function publish(state?: Link["state"]) {
    try {
      warn("");
      setLink(
        await api<Link>(
          "forms",
          "POST",
          state
            ? {
                ...ids,
                action: "set_form_link",
                state,
                expectedRevision: table.revision,
                mutationId: crypto.randomUUID(),
              }
            : { ...ids, action: "form_status" },
        ),
      );
    } catch {
      warn(tr("请先同步表单设置后重试"));
    }
  }
  const drag = useRef(-1);
  const url = link?.token ? location.origin + "/#/respond/" + link.token : "";
  function validate() {
    try {
      formSchema.parse(draft);
      const result = publishedForm(table, { ...view, form: draft });
      if (!result.fields.length) throw Error();
      return result;
    } catch {
      warn(tr("请检查字段默认值和可见性"));
    }
  }
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setLink(undefined);
          edit(initial());
          mark(false);
          see(false);
          show(true);
          if (online) void publish();
        }}
      >
        {tr("表单设置")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => (!v && dirty ? askDiscard(true) : show(v))}
      >
        <DialogContent className="sm:max-w-4xl overflow-auto max-h-[92dvh] grid-cols-[minmax(0,1fr)]">
          <DialogTitle>{tr("表单设置")}</DialogTitle>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                if (preview || validate()) see(!preview);
              }}
            >
              {tr(preview ? "返回编辑" : "预览表单")}
            </Button>
            <Button
              disabled={!dirty}
              onClick={() => {
                if (validate()) {
                  save({ ...view, form: draft });
                  mark(false);
                  warn("");
                }
              }}
            >
              {tr("保存")}
            </Button>
          </div>
          {preview ? (
            <Answer
              data={{
                form: publishedForm(table, { ...view, form: draft }),
                version: "preview",
              }}
            />
          ) : (
            <div className="grid gap-6 md:grid-cols-[1fr_16rem]">
              <div className="grid gap-3 content-start">
                <Input
                  aria-label={tr("表单标题")}
                  value={draft.title}
                  onChange={(e) => patch({ title: e.target.value })}
                />
                <Input
                  placeholder={tr("表单说明")}
                  value={draft.description}
                  onChange={(e) => patch({ description: e.target.value })}
                />
                {draft.fields.map((f, i) => {
                  const field = base.fields.find((x) => x.id === f.id)!;
                  const update = (p: Partial<typeof f>) =>
                    patch({
                      fields: draft.fields.map((x) =>
                        x.id === f.id ? { ...x, ...p } : x,
                      ),
                    });
                  function move(to: number) {
                    const list = [...draft.fields];
                    const from = drag.current;
                    if (from < 0 || to < 0 || to >= list.length) return;
                    list.splice(to, 0, ...list.splice(from, 1));
                    patch({ fields: list });
                    drag.current = -1;
                  }
                  return (
                    <div
                      className="grid gap-2 rounded-lg border border-border p-3"
                      key={f.id}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => move(i)}
                    >
                      <div className="flex items-center gap-2">
                        <Button
                          draggable
                          size="icon-sm"
                          variant="ghost"
                          aria-label={tr("移动") + field.title}
                          onDragStart={() => (drag.current = i)}
                          onKeyDown={(e) => {
                            if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                              drag.current = i;
                              move(i + (e.key === "ArrowUp" ? -1 : 1));
                            }
                          }}
                        >
                          <GripVertical />
                        </Button>
                        <strong className="mr-auto">{field.title}</strong>
                        <Button
                          size="sm"
                          disabled={f.hidden}
                          variant={f.required ? "secondary" : "ghost"}
                          aria-pressed={f.required}
                          aria-label={field.title + tr("必填")}
                          onClick={() => update({ required: !f.required })}
                        >
                          {tr("必填")}
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={field.title + tr("隐藏")}
                          aria-pressed={f.hidden}
                          onClick={() => update({ hidden: !f.hidden })}
                        >
                          {f.hidden ? <EyeOff /> : <Eye />}
                        </Button>
                      </div>
                      <div className="flex gap-2">
                        {!f.hidden && (
                          <Input
                            placeholder={tr("字段说明")}
                            value={f.hint}
                            onChange={(e) => update({ hint: e.target.value })}
                          />
                        )}
                        {field.type !== "attachment" && (
                          <Input
                            placeholder={tr("默认值")}
                            value={f.value}
                            onChange={(e) => update({ value: e.target.value })}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="grid content-start gap-3">
                <strong>{tr("发布设置")}</strong>
                {online ? (
                  <>
                    <Button
                      disabled={dirty || !view.form}
                      onClick={() => publish("published")}
                    >
                      {tr("发布表单")}
                    </Button>
                    {link?.token && link.state !== "revoked" && (
                      <>
                        <div className="flex">
                          <Input readOnly value={url} />
                          <Button
                            aria-label={tr("复制链接")}
                            onClick={() => navigator.clipboard.writeText(url)}
                          >
                            <Copy />
                          </Button>
                        </div>
                        <p>
                          {tr("已提交")} · {link.total}
                        </p>
                        <Button
                          variant="outline"
                          disabled={link.state === "paused"}
                          onClick={() => publish("paused")}
                        >
                          {tr("暂停接收")}
                        </Button>
                        <Button
                          variant="destructive"
                          onClick={() => publish("revoked")}
                        >
                          {tr("撤销链接")}
                        </Button>
                      </>
                    )}
                  </>
                ) : (
                  <p>{tr("登录并同步后可发布公开表单")}</p>
                )}
                <label>
                  {tr("截止时间")}
                  <Input
                    type="datetime-local"
                    value={
                      draft.until
                        ? new Date(
                            draft.until -
                              new Date(draft.until).getTimezoneOffset() * 60000,
                          )
                            .toISOString()
                            .slice(0, 16)
                        : ""
                    }
                    onChange={(e) =>
                      patch({
                        until: e.target.value
                          ? Date.parse(e.target.value)
                          : undefined,
                      })
                    }
                  />
                </label>
                <label>
                  {tr("提交上限")}
                  <Input
                    type="number"
                    min={1}
                    value={draft.limit ?? ""}
                    onChange={(e) =>
                      patch({
                        limit: e.target.value
                          ? Number(e.target.value)
                          : undefined,
                      })
                    }
                  />
                </label>
                <Input
                  placeholder={tr("按钮文字")}
                  value={draft.submit}
                  onChange={(e) => patch({ submit: e.target.value })}
                />
                <Input
                  placeholder={tr("成功提示")}
                  value={draft.success}
                  onChange={(e) => patch({ success: e.target.value })}
                />
              </div>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
        </DialogContent>
        {discard && (
          <ConfirmChange
            title="放弃未保存的更改？"
            description="当前表单设置尚未保存，离开后将丢失本次修改。"
            cancel="继续编辑"
            confirm="放弃更改"
            dismiss={() => askDiscard(false)}
            accept={() => {
              askDiscard(false);
              mark(false);
              show(false);
            }}
          />
        )}
      </Dialog>
    </>
  );
}
