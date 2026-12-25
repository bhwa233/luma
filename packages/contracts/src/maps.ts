import { geoFields, geoLayers } from "./geography";
import { z } from "zod";
import type { Block } from "./index";

export const mapLimit = 1000;
export const mapName = z.string().trim().min(1).max(120);
const id = z.string().regex(/^[\w-]{1,160}$/);
export const coords = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export const placeData = coords.extend({
  ...geoFields,
  category: z.string().max(120).optional(),
  name: mapName,
  address: z.string().max(500).default(""),
  note: z.string().max(2000).default(""),
  osm: z
    .string()
    .regex(/^[NWR]\d+$/)
    .optional(),
});
export const placeSchema = placeData.extend({ id });
export type Place = z.infer<typeof placeSchema>;
export const mapData = z.object({
  block_id: id,
  title: mapName,
  layers: geoLayers.optional(),
  cluster: z.boolean().nullish(),
  places: z
    .array(placeSchema)
    .max(mapLimit)
    .refine((ps) => new Set(ps.map((p) => p.id)).size === ps.length),
});
export type NoteMap = z.infer<typeof mapData>;
export function mapsIn(doc: Block) {
  const maps: NoteMap[] = [];
  function visit(b: Block) {
    if (b.type === "placeMap") maps.push(mapData.parse(b.attrs));
    b.content?.forEach(visit);
  }
  visit(doc);
  if (new Set(maps.map((m) => m.block_id)).size !== maps.length)
    throw Error("duplicate map");
  return maps;
}
export function placeSummary(p: Place) {
  return [p.name, p.category, p.address, p.lat + ", " + p.lng, p.note, p.osm]
    .filter(Boolean)
    .join(" · ");
}
export function editMap(
  doc: Block,
  action: string,
  input: Record<string, unknown>,
  mid: string,
) {
  const maps = mapsIn(doc);
  if (action === "create_map") {
    const attrs = mapData.parse({
      block_id: mid,
      title: input.title,
      places: [],
    });
    (doc.content ??= []).push(
      { type: "placeMap", attrs },
      { type: "paragraph", attrs: { block_id: crypto.randomUUID() } },
    );
    return { mapId: mid };
  }
  const map = maps.find((m) => m.block_id === input.mapId);
  if (!map) throw Error("map");
  const existing = map.places.find((p) => p.id === input.placeId);
  const placeId = action === "add_place" ? mid : existing?.id;
  if (!placeId) throw Error("place");
  if (action === "add_place")
    map.places.push({ ...placeData.parse(input.place), id: placeId });
  else if (action === "delete_place")
    map.places = map.places.filter((p) => p.id !== placeId);
  else if (action === "update_place" && existing) {
    const patch = placePatch.parse(input.changes);
    if (patch.lat !== undefined) delete existing.osm;
    Object.assign(existing, patch);
  } else throw Error("action");
  function replace(b: Block) {
    if (b.type === "placeMap" && b.attrs?.block_id === input.mapId)
      b.attrs = mapData.parse(map);
    else b.content?.forEach(replace);
  }
  replace(doc);
  return { mapId: map.block_id, placeId };
}
export const placePatch = z
  .object({
    ...geoFields,
    category: z.string().max(120).optional(),
    name: mapName.optional(),
    address: z.string().max(500).optional(),
    note: z.string().max(2000).optional(),
    ...coords.partial().shape,
  })
  .strict()
  .refine(
    (v) =>
      Object.keys(v).length > 0 &&
      (v.lat === undefined) === (v.lng === undefined),
  );

const response = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
      properties: z.record(z.string(), z.unknown()),
    }),
  ),
});
export async function searchPlaces(
  query: string,
  endpoint = "https://photon.komoot.io/api/",
  signal?: AbortSignal,
) {
  const url = new URL(endpoint);
  url.searchParams.set("q", query.trim());
  url.searchParams.set("limit", "6");
  url.searchParams.set("lang", "default");
  const result = await fetch(url.toString(), {
    signal: signal ?? AbortSignal.timeout(9000),
    ...(typeof window === "undefined" ? {} : { credentials: "omit" as const }),
    redirect: "manual",
  });
  if (!result.ok) throw Error("search");
  return response.parse(await result.json()).features.flatMap(
    ({
      geometry: {
        coordinates: [lng, lat],
      },
      properties: p,
    }) => {
      const address = [
        ...new Set(
          [
            p.country,
            p.state,
            p.city,
            p.district,
            p.street,
            p.housenumber,
          ].filter((x) => typeof x === "string"),
        ),
      ].join(" · ");
      const item = placeData.safeParse({
        lat,
        lng,
        name: p.name || p.street || address,
        address,
        osm: p.osm_id ? String(p.osm_type) + p.osm_id : undefined,
      });
      return item.success ? [item.data] : [];
    },
  );
}
