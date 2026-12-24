import { useContext, useState } from "react";
import { Workspace } from "./workspace-context";
import type { Field } from "@luma/contracts";
import { tr } from "./i18n";
import { RichCell, richValue } from "./RichFields";
import { OptionValue } from "./OptionValue";
import { LinkedCell } from "./LinkedCell";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Picker } from "./TableControls";
import { DateCell } from "./DateCell";
import { ChoicePicker, type ChoiceSave } from "./ChoicePicker";
import { parseValue } from "./field-values";
export function DetailValue({
  recordId,
  tableId,
  field: f,
  value,
  update,
}: {
  field: Field;
  value: string;
  update: ChoiceSave;
  recordId?: string;
  tableId?: string;
}) {
  const { items } = useContext(Workspace);
  const [editing, edit] = useState(false);
  const [invalid, warn] = useState(false);
  if (f.type === "location" || f.display)
    return <RichCell field={f} value={value} save={update} />;
  if (f.type === "button" || f.system)
    return <span>{richValue(f, value)}</span>;
  if (f.multiline)
    return (
      <textarea
        className="border border-border rounded-lg p-2 min-h-28"
        aria-label={f.title}
        key={value}
        defaultValue={value}
        onBlur={(e) => update(e.target.value)}
      />
    );
  if (
    (f.inverse && !recordId) ||
    f.system ||
    f.type === "formula" ||
    f.type === "lookup"
  )
    return <span>{value}</span>;
  if (f.type === "relation" || f.type === "attachment")
    return (
      <LinkedCell
        recordId={recordId}
        tableId={tableId}
        field={f}
        value={value}
        save={update}
      />
    );
  if (f.type === "date" || f.type === "multi" || f.type === "choice") {
    const props = {
      anchor: { inset: 0, width: "100%", height: "100%" },
      save: update,
      value,
      close: () => edit(false),
    };
    return (
      <div className="relative">
        <Button
          variant="ghost"
          className="justify-start w-full"
          aria-label={f.title}
          onClick={() => edit(true)}
        >
          {value ? <OptionValue field={f} value={value} /> : tr("未填写")}
        </Button>
        {editing &&
          (f.type === "date" ? (
            <DateCell label={f.title} {...props} />
          ) : (
            <ChoicePicker field={f} {...props} />
          ))}
      </div>
    );
  }
  if (f.type === "note")
    return (
      <Picker
        label={f.title}
        value={value}
        change={update}
        options={[
          { value: "", label: tr("未填写") },
          ...items
            .filter((n) => n.kind === "note")
            .map((n) => ({ label: n.title || tr("未命名"), value: n.id })),
        ]}
      />
    );
  if (f.type === "check")
    return (
      <Button
        aria-pressed={!!value}
        variant="ghost"
        onClick={() => update(value ? "" : "1")}
      >
        {value ? tr("已勾选") : tr("未勾选")}
      </Button>
    );
  return (
    <div>
      <Input
        aria-label={f.title}
        key={value}
        defaultValue={value}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing)
            e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const v = parseValue(f, e.target.value, items);
          warn(v === undefined);
          if (v !== undefined) update(v);
          else e.target.value = value;
        }}
      />
      {invalid && <small role="alert">{tr("输入格式有误，已保留原值")}</small>}
    </div>
  );
}
