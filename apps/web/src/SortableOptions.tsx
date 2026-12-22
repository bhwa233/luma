import {
  closestCenter,
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { createPortal } from "react-dom";
import { useState, type ReactNode } from "react";
import { GripVertical, X } from "lucide-react";
import { Button } from "./ui/button";
import { tr } from "./i18n";

type Item = { id: string; value: string; color: string };
type Move = (from: number, to: number) => void;
function SortableRow({
  id,
  index,
  move,
  children,
}: {
  id: string;
  index: number;
  move: Move;
  children: ReactNode;
}) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      className="option-row flex items-center gap-1 rounded-md"
      data-dragging={isDragging || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <Button
        ref={setActivatorNodeRef}
        type="button"
        variant="ghost"
        size="icon-xs"
        className="touch-none cursor-grab active:cursor-grabbing"
        {...attributes}
        {...listeners}
        aria-label={tr("移动选项 ") + (index + 1)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            move(index, index + (e.key === "ArrowUp" ? -1 : 1));
          }
        }}
      >
        <GripVertical />
      </Button>
      {children}
    </div>
  );
}
export function SortableOptions({
  items,
  move,
  children,
}: {
  items: Item[];
  move: Move;
  children: (index: number) => ReactNode;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const [active, setActive] = useState<Item>();
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={(e) => setActive(items.find((i) => i.id === e.active.id))}
      onDragCancel={() => setActive(undefined)}
      onDragEnd={({ active, over }) => {
        setActive(undefined);
        if (over && active.id !== over.id)
          move(
            items.findIndex((i) => i.id === active.id),
            items.findIndex((i) => i.id === over.id),
          );
      }}
    >
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        <div className="grid max-h-48 gap-1 overflow-y-auto overflow-x-hidden">
          {items.map(({ id }, index) => (
            <SortableRow key={id} id={id} index={index} move={move}>
              {children(index)}
            </SortableRow>
          ))}
        </div>
      </SortableContext>
      {createPortal(
        <DragOverlay
          zIndex={110}
          dropAnimation={{ duration: 160, easing: "ease-out" }}
        >
          {active && (
            <div
              aria-hidden
              className="option-overlay flex items-center h-full gap-2 rounded-md px-1.5 text-sm shadow-xl"
            >
              <GripVertical className="size-4" />
              <span
                className="size-3.5 rounded-full shrink-0"
                style={{ background: active.color }}
              />
              <span className="truncate flex-1">
                {active.value || tr("选项名称")}
              </span>
              <X className="size-4" />
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
