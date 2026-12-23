import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown } from "lucide-react";
import { tr } from "./i18n";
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

type Option = { value: string; label: string };
type Props = {
  label: string;
  value: string;
  options: Option[];
  change: (value: string) => void;
};

export function BoardSelect({ label, value, options, change }: Props) {
  const current = options.find((o) => o.value === value) ?? options[0];
  if (options.length > 8) {
    return (
      <Combobox.Root
        items={options}
        value={current}
        isItemEqualToValue={(a, b) => a.value === b.value}
        onValueChange={(o) => {
          if (o) change(o.value);
        }}
      >
        <Combobox.Trigger
          aria-label={label}
          className="wb-picker"
          render={<Button variant="outline" />}
        >
          <span>{current.label}</span>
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
                aria-label={tr("搜索") + " " + label}
                placeholder={tr("搜索")}
              />
              <Combobox.Empty className="wb-empty">
                {tr("暂无匹配记录")}
              </Combobox.Empty>
              <ScrollArea className="wb-results">
                <Combobox.List>
                  {(o: Option) => (
                    <Combobox.Item
                      key={o.value}
                      value={o}
                      className="wb-option"
                    >
                      <span>{o.label}</span>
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
      items={options}
      value={current.value}
      onValueChange={(v) => {
        if (v !== null) change(v);
      }}
    >
      <SelectTrigger className="wb-picker" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="wb-options"
      >
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
