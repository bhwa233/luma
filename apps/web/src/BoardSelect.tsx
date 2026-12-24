import "./picker.css";
import { Children, isValidElement, useState, type ReactNode } from "react";
import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ScrollArea } from "./ui/scroll-area";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "./ui/select";

type Option = {
  tint?: string;
  value: string;
  label: string;
  disabled?: boolean;
};
type Props = {
  label?: string;
  name?: string;
  required?: boolean;
  className?: string;
  value: string;
  options: Option[];
  change: (value: string) => void;
};

function optionLabel(o: Option) {
  return o.tint ? (
    <>
      <span
        aria-hidden="true"
        className="inline-block size-2 rounded-full mr-1"
        style={{ backgroundColor: o.tint }}
      />
      {o.label}
    </>
  ) : (
    o.label
  );
}
export function BoardSelect({
  label,
  value,
  options,
  change,
  name,
  required,
  className = "wb-picker",
}: Props) {
  const english = document.documentElement.lang.startsWith("en");
  const searchLabel = english ? "Search" : "搜索";
  const current = options.find((o) => o.value === value) ?? options[0];
  if (options.length > 8) {
    return (
      <Combobox.Root
        name={name}
        required={required}
        itemToStringValue={(o) => o.value}
        items={options}
        value={current}
        isItemEqualToValue={(a, b) => a.value === b.value}
        onValueChange={(o) => {
          if (o) change(o.value);
        }}
      >
        <Combobox.Trigger
          aria-label={label}
          className={className}
          render={<Button variant="outline" />}
        >
          <span>{current && optionLabel(current)}</span>
          <ChevronDown size={15} />
        </Combobox.Trigger>
        <Combobox.Portal>
          <Combobox.Positioner
            align="start"
            sideOffset={4}
            className="wb-position"
          >
            <Combobox.Popup className="wb-options">
              <Combobox.Input
                render={<Input />}
                aria-label={searchLabel + " " + (label ?? "")}
                placeholder={searchLabel}
              />
              <Combobox.Empty className="wb-empty">
                {english ? "No matching records" : "暂无匹配记录"}
              </Combobox.Empty>
              <ScrollArea className="wb-results">
                <Combobox.List>
                  {(o: Option) => (
                    <Combobox.Item
                      key={o.value}
                      disabled={o.disabled}
                      data-value={o.value}
                      value={o}
                      className="wb-option"
                    >
                      <span>{optionLabel(o)}</span>
                      <Combobox.ItemIndicator>
                        <Check size={15} />
                      </Combobox.ItemIndicator>
                    </Combobox.Item>
                  )}
                </Combobox.List>
              </ScrollArea>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
    );
  }
  return (
    <Select
      name={name}
      required={required}
      items={options}
      value={current?.value ?? null}
      onValueChange={(v) => {
        if (v !== null) change(v);
      }}
    >
      <SelectTrigger
        disabled={!options.length}
        className={className}
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="wb-options"
      >
        {options.map((o) => (
          <SelectItem
            key={o.value}
            disabled={o.disabled}
            data-value={o.value}
            value={o.value}
          >
            {optionLabel(o)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// Option elements are data only. Render a single shadcn control and keep
// uncontrolled forms (including required schedule fields) in sync.
export function FieldSelect({
  children,
  value,
  defaultValue,
  change,
  name,
  required,
  className,
  "aria-label": label,
}: {
  children: ReactNode;
  value?: string;
  defaultValue?: string;
  change?: (value: string) => void;
  name?: string;
  required?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  const options: Option[] = [];
  Children.forEach(children, (child) => {
    if (
      isValidElement<{ value: string; disabled?: boolean; children?: string }>(
        child,
      )
    ) {
      const { value, children, disabled } = child.props;
      options.push({ value, label: children ?? "", disabled });
    }
  });
  const [local, set] = useState(defaultValue);
  const selected =
    options.find((o) => o.value === (value ?? local)) ??
    options.find((o) => !o.disabled);
  return (
    <BoardSelect
      name={name}
      required={required}
      label={label}
      className={"field-picker " + (className ?? "")}
      options={options}
      value={selected?.value ?? ""}
      change={(v) => {
        set(v);
        change?.(v);
      }}
    />
  );
}
