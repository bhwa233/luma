import { FieldSelect } from "./BoardSelect";
import { useState } from "react";
import {
  scheduleSchema,
  validateSchedule,
  taskEdit,
  type Schedule,
  type Field,
  type Scheduled,
  type TaskEdit,
} from "@luma/contracts";
import { tr, locale } from "./i18n";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { localDay } from "./field-values";
export function Settings({
  settings,
  fields,
  close,
  save,
}: {
  settings: Schedule;
  fields: Field[];
  close: () => void;
  save: (s: Schedule) => void;
}) {
  const [error, fail] = useState("");
  const dates = fields.filter((f) => f.type === "date" && !f.system);
  const options = (
    name: keyof Schedule,
    title: string,
    fields: Field[],
    required = false,
  ) => (
    <label className="grid gap-1">
      {tr(title)}
      <FieldSelect
        className="p-2 rounded-lg border"
        name={name}
        required={required}
        defaultValue={String(settings[name] ?? "")}
      >
        {!required && <option value="">{tr("无")}</option>}
        {fields.map((f) => (
          <option key={f.id} value={f.id}>
            {f.title}
          </option>
        ))}
      </FieldSelect>
    </label>
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="studio config-rail max-h-[90dvh] overflow-auto sm:max-w-lg">
        <DialogTitle>{tr("排期设置")}</DialogTitle>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const list = (k: string) =>
              String(form.get(k))
                .split(/[，,\s]+/)
                .filter(Boolean);
            const value = scheduleSchema.safeParse({
              ...settings,
              startField: form.get("startField") || undefined,
              endField: form.get("endField"),
              progressField: form.get("progressField") || undefined,
              colorField: form.get("colorField") || undefined,
              weekdays: form.getAll("weekday").map(Number),
              holidays: list("holidays"),
              workdays: list("workdays"),
              cascade: form.has("cascade"),
            });
            if (!value.success) return fail(tr("请选择工作日并检查日期格式"));
            try {
              validateSchedule(value.data, fields);
              save(value.data);
            } catch (err) {
              fail(tr((err as Error).message));
            }
          }}
        >
          <div className="grid gap-3 grid-cols-2">
            {options("startField", "开始日期字段", dates)}
            {options("endField", "结束日期字段", dates, true)}
            {options(
              "progressField",
              "进度字段",
              fields.filter((f) => f.type === "number" && !f.system),
            )}
            {options("colorField", "按字段着色", fields)}
          </div>
          <fieldset>
            <legend className="mb-2">{tr("工作日")}</legend>
            <div className="flex flex-wrap justify-between gap-1">
              {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                <label className="grid justify-items-center gap-1" key={day}>
                  <input
                    name="weekday"
                    type="checkbox"
                    value={day}
                    defaultChecked={(
                      settings.weekdays ?? [1, 2, 3, 4, 5]
                    ).includes(day)}
                  />
                  {new Date(2025, 0, 5 + day).toLocaleDateString(locale, {
                    weekday: "short",
                  })}
                </label>
              ))}
            </div>
          </fieldset>
          {(["holidays", "workdays"] as const).map((key) => (
            <label key={key}>
              {tr(key === "holidays" ? "节假日" : "调休工作日")}
              <Input
                name={key}
                defaultValue={settings[key]?.join(", ")}
                placeholder="2026-01-01, 2026-01-02"
              />
            </label>
          ))}
          <label>
            <input
              name="cascade"
              type="checkbox"
              defaultChecked={settings.cascade !== false}
            />{" "}
            {tr("前置任务完成后按工作日顺延")}
          </label>
          <small>
            {tr(
              "保存会按新日历检查依赖，顺延冲突任务。父任务按工作日加权汇总进度。",
            )}
          </small>
          {error && <p role="alert">{error}</p>}
          <Button type="submit">{tr("保存排期设置")}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
export function TaskDialog({
  task,
  all,
  title,
  close,
  save,
}: {
  task: Scheduled;
  all: Scheduled[];
  title: (id: string) => string;
  close: () => void;
  save: (value: TaskEdit) => void;
}) {
  const [error, fail] = useState("");
  const [milestone, mark] = useState(task.milestone);
  const [search, find] = useState("");
  const [deps, pick] = useState(task.predecessors);
  const today = localDay(new Date());
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-lg">
        <DialogTitle>
          {tr("安排任务")} · {title(task.id)}
        </DialogTitle>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const data = taskEdit.safeParse({
              id: task.id,
              start: form.get(milestone ? "end" : "start"),
              end: form.get("end"),
              progress: Number(form.get("progress")),
              milestone,
              color: form.has("auto") ? undefined : form.get("color"),
              predecessors: deps,
            });
            if (!data.success) return fail(tr("请检查任务日期与依赖"));
            try {
              save(data.data);
            } catch (err) {
              fail(tr((err as Error).message));
            }
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <label>
              {tr("开始日期")}
              <Input
                name="start"
                disabled={milestone}
                type="date"
                required
                defaultValue={task.start ?? today}
              />
            </label>
            <label>
              {tr("结束日期")}
              <Input
                name="end"
                type="date"
                required
                defaultValue={task.end ?? today}
              />
            </label>
            <label>
              {tr("进度 (%)")}
              <Input
                type="number"
                name="progress"
                min={0}
                max={100}
                step="any"
                defaultValue={task.progress}
              />
            </label>
            <label className="flex gap-2 items-center">
              <input
                type="checkbox"
                checked={milestone}
                onChange={(e) => mark(e.target.checked)}
              />
              {tr("里程碑")}
            </label>
          </div>
          <div className="flex gap-3">
            <input
              type="color"
              aria-label={tr("任务颜色")}
              name="color"
              defaultValue={task.color ?? "#3975d5"}
              onChange={(e) => {
                (
                  e.target.form!.elements.namedItem("auto") as HTMLInputElement
                ).checked = false;
              }}
            />
            <label>
              <input type="checkbox" name="auto" defaultChecked={!task.color} />{" "}
              {tr("自动配色")}
            </label>
          </div>
          <Input
            placeholder={tr("搜索前置任务")}
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <div className="max-h-40 overflow-y-auto grid gap-1">
            {all
              .filter(
                (t) =>
                  !t.parent &&
                  t.id !== task.id &&
                  title(t.id).toLowerCase().includes(search.toLowerCase()),
              )
              .map((t) => (
                <label key={t.id} className="truncate">
                  <input
                    type="checkbox"
                    checked={deps.includes(t.id)}
                    onChange={(e) =>
                      pick(
                        e.target.checked
                          ? [...deps, t.id]
                          : deps.filter((id) => id !== t.id),
                      )
                    }
                  />{" "}
                  {title(t.id)}
                </label>
              ))}
          </div>
          {error && <p role="alert">{error}</p>}
          <Button type="submit">{tr("保存任务")}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
