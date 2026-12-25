import { z } from "zod";
import type { Resource } from "./index";
import { HOME_BOARD_ID } from "./homeId";

const id = z.string().min(1).max(512);
const coordinate = z.number().finite().min(-10_000_000).max(10_000_000);
const point = z.tuple([coordinate, coordinate]);
const elementType = z.enum([
  "rectangle",
  "ellipse",
  "diamond",
  "text",
  "line",
  "arrow",
  "freedraw",
]);
const binding = z.object({
  elementId: id,
  focus: z.number().finite(),
  gap: z.number().finite(),
  fixedPoint: point.nullable().optional(),
});
const annotation = z
  .object({
    id,
    type: elementType,
    x: coordinate,
    y: coordinate,
    width: coordinate,
    height: coordinate,
    angle: z.number().finite().optional(),
    strokeColor: z.string().max(64).optional(),
    backgroundColor: z.string().max(64).optional(),
    fillStyle: z.enum(["hachure", "cross-hatch", "solid", "zigzag"]).optional(),
    strokeWidth: z.number().finite().optional(),
    strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
    roughness: z.number().finite().optional(),
    opacity: z.number().finite().optional(),
    groupIds: z.array(id).max(100).optional(),
    roundness: z
      .object({ type: z.number(), value: z.number().optional() })
      .nullable()
      .optional(),
    seed: z.number().int().optional(),
    version: z.number().int().optional(),
    versionNonce: z.number().int().optional(),
    index: z.string().max(128).nullable().optional(),
    locked: z.boolean().optional(),
    text: z.string().max(20000).optional(),
    originalText: z.string().max(20000).optional(),
    fontFamily: z.number().optional(),
    fontSize: z.number().finite().positive().max(10000).optional(),
    textAlign: z.enum(["left", "center", "right"]).optional(),
    verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
    lineHeight: z.number().finite().positive().max(100).optional(),
    autoResize: z.boolean().optional(),
    points: z.array(point).max(20000).optional(),
    pressures: z.array(z.number().finite()).max(20000).optional(),
    simulatePressure: z.boolean().optional(),
    startBinding: binding.nullable().optional(),
    endBinding: binding.nullable().optional(),
    startArrowhead: z.string().max(32).nullable().optional(),
    endArrowhead: z.string().max(32).nullable().optional(),
    containerId: id.nullable().optional(),
    boundElements: z
      .array(z.object({ id, type: z.enum(["arrow", "text"]) }))
      .max(1000)
      .nullable()
      .optional()
      .transform((value) => (value?.length ? value : [])),
  })
  .refine(
    (a) =>
      !a.id.startsWith("luma-card:") &&
      !a.id.startsWith("luma-edge:") &&
      (a.type !== "text" || !!a.text) &&
      (a.type !== "freedraw" || !!a.points?.length || !!a.width || !!a.height),
    "Invalid note map annotation",
  );
export const noteMapSchema = z
  .strictObject({
    version: z.literal(1),
    positions: z
      .array(z.strictObject({ id, x: coordinate, y: coordinate }))
      .max(20000),
    collapsed: z.array(id).max(20000),
    annotations: z.array(annotation).max(1000),
  })
  .refine(
    (v) =>
      new Set(v.positions.map((p) => p.id)).size === v.positions.length &&
      new Set(v.annotations.map((a) => a.id)).size === v.annotations.length &&
      JSON.stringify(v).length <= 450000,
    "Note map exceeds scene limits",
  );
export type NoteMapLayout = z.infer<typeof noteMapSchema>;
export type NoteMapAnnotation = z.infer<typeof annotation>;
export const emptyNoteMap = (): NoteMapLayout => ({
  version: 1,
  positions: [],
  collapsed: [],
  annotations: [],
});
export const mapAnnotation = (element: unknown) =>
  annotation.safeParse(element);
export const CARD_WIDTH = 256;
export const CARD_HEIGHT = 128;
export type MapNode = {
  resource: Resource;
  x: number;
  y: number;
  parent: string | null;
  children: number;
};

// Use the authoritative resource tree. The canvas is a projection, never a second hierarchy.
export function noteMapLayout(
  resources: Resource[],
  state: NoteMapLayout,
): MapNode[] {
  const visible = resources.filter(
    (r) =>
      r.id !== HOME_BOARD_ID &&
      !isMapId(r.id) &&
      !r.detailOf &&
      !r.deleted &&
      !r.purged,
  );
  const byId = new Map(visible.map((r) => [r.id, r]));
  const children = new Map<string | null, Resource[]>();
  for (const r of visible) {
    const parent =
      r.parent && r.parent !== r.id && byId.has(r.parent) ? r.parent : null;
    const list = children.get(parent) ?? [];
    list.push(r);
    children.set(parent, list);
  }
  // The directory supplies the active user sort order.
  const collapsed = new Set(state.collapsed),
    used = new Set<string>(),
    hidden = new Set<string>();
  const positions = new Map(state.positions.map((p) => [p.id, p]));
  const nodes: MapNode[] = [];
  const roots = children.get(null) ?? [];
  // Iterative traversal also handles malformed imported cycles without recursing forever.
  const visit = (root: Resource) => {
    const stack: {
      resource: Resource;
      depth: number;
      parent: string | null;
      hide: boolean;
    }[] = [{ resource: root, depth: 0, parent: null, hide: false }];
    while (stack.length) {
      const { resource: r, depth, parent, hide } = stack.pop()!;
      if (used.has(r.id)) continue;
      used.add(r.id);
      const list = children.get(r.id) ?? [];
      if (hide) hidden.add(r.id);
      else {
        nodes.push({
          resource: r,
          parent,
          x: 40 + depth * 360,
          y: 0,
          children: list.length,
        });
      }
      for (let i = list.length - 1; i >= 0; i--)
        stack.push({
          resource: list[i],
          depth: depth + 1,
          parent: r.id,
          hide: hide || collapsed.has(r.id),
        });
    }
  };
  for (const root of roots) visit(root);
  for (const r of visible) if (!used.has(r.id) && !hidden.has(r.id)) visit(r);
  // Put leaves in directory order and center each parent around its visible children.
  const groups = new Map<string, MapNode[]>();
  for (const node of nodes)
    if (node.parent) {
      const group = groups.get(node.parent) ?? [];
      group.push(node);
      groups.set(node.parent, group);
    }
  let row = 0;
  for (const node of nodes)
    if (!groups.has(node.resource.id)) node.y = 45 + row++ * 160;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const group = groups.get(nodes[i].resource.id);
    if (group?.length)
      nodes[i].y = (group[0].y + group[group.length - 1].y) / 2;
  }
  // Keep manual coordinates fixed. Give automatically placed cards a free
  // row in their column, even when a sibling was moved into their slot.
  const occupied = new Map<number, Set<number>>();
  function reserve(column: number, row: number) {
    let slots = occupied.get(column);
    if (!slots) occupied.set(column, (slots = new Set()));
    slots.add(row);
  }
  const rowHeight = 160;
  for (const node of nodes) {
    const pos = positions.get(node.resource.id);
    if (!pos) continue;
    node.x = pos.x;
    node.y = pos.y;
    for (
      let col = Math.floor((pos.x - 40) / 360);
      col <= Math.ceil((pos.x - 40) / 360);
      col++
    ) {
      if (Math.abs(40 + col * 360 - pos.x) >= CARD_WIDTH) continue;
      const y = (pos.y - 45) / rowHeight;
      for (let slot = Math.floor(y); slot <= Math.ceil(y); slot++)
        if (Math.abs(slot - y) * rowHeight < CARD_HEIGHT) reserve(col, slot);
    }
  }
  const last = new Map<number, number>();
  for (const node of nodes) {
    if (positions.has(node.resource.id)) continue;
    const col = (node.x - 40) / 360;
    let slot = Math.max(
      Math.round((node.y - 45) / rowHeight),
      (last.get(col) ?? -1) + 1,
    );
    while (occupied.get(col)?.has(slot)) slot++;
    node.y = 45 + slot * rowHeight;
    last.set(col, slot);
  }
  return nodes;
}

import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { NoteResource } from "./document";

// Private scene records use the existing note revision log, never a dashboard revision.
export function mapId(folder: string | null) {
  return folder === null
    ? "luma-global-map"
    : "luma-map-" + bytesToHex(sha256(new TextEncoder().encode(folder)));
}
export const isMapId = (id: string) =>
  id === "luma-global-map" || /^luma-map-[a-f0-9]{64}$/.test(id);
export function mapResource(
  parent: string | null,
  noteMap: NoteMapLayout,
): NoteResource {
  return {
    kind: "note",
    id: mapId(parent),
    parent,
    title: "笔记地图",
    revision: 0,
    doc: { type: "doc", content: [] },
    pageStyle: { noteMap },
  };
}
export function initialLayout(
  resources: Resource[],
  root: string | null,
): NoteMapLayout {
  const branches = new Set(resources.map((r) => r.parent));
  return {
    ...emptyNoteMap(),
    collapsed: resources
      .filter(
        (r) =>
          r.id !== root &&
          branches.has(r.id) &&
          (root !== null || r.parent !== null),
      )
      .map((r) => r.id),
  };
}
