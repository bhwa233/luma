import { z } from "zod";
import { area } from "@turf/area";
import { length } from "@turf/length";
import { distance } from "@turf/distance";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import type { Place } from "./maps";
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const key = z.string().regex(/^[\w-]{1,160}$/);
export const geoLayers = z
  .array(
    z.strictObject({
      id: key,
      title: z.string().trim().min(1).max(80),
      color,
      hidden: z.boolean().optional(),
      locked: z.boolean().optional(),
    }),
  )
  .max(64)
  .refine((a) => new Set(a.map((l) => l.id)).size === a.length);
export type GeoLayers = z.infer<typeof geoLayers>;
const xy = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);
export type XY = z.infer<typeof xy>;
const line = z.array(xy).min(2).max(5000);
const ring = line
  .min(4)
  .refine((c) => c[0].every((v, i) => v === c.at(-1)![i]), "多边形需要闭合");
const polygon = z.array(ring).min(1).max(128);
const path = z.strictObject({
  type: z.literal("LineString"),
  coordinates: line,
});
export const geometry = z
  .discriminatedUnion("type", [
    z.strictObject({ type: z.literal("Point"), coordinates: xy }),
    path,
    z.strictObject({ type: z.literal("Polygon"), coordinates: polygon }),
    z.strictObject({
      type: z.literal("MultiLineString"),
      coordinates: z.array(line).min(1).max(128),
    }),
    z.strictObject({
      type: z.literal("MultiPolygon"),
      coordinates: z.array(polygon).min(1).max(128),
    }),
  ])
  .refine((g) => JSON.stringify(g).length < 90000);
export type Geometry = z.infer<typeof geometry>;
export const routeInput = {
  stops: z.array(xy).min(2).max(20),
  mode: z.enum(["auto", "pedestrian", "bicycle"]),
};
export const geoFields = {
  geometry: geometry.optional(),
  layerId: key.optional(),
  color: color.optional(),
  weight: z.number().int().min(1).max(12).optional(),
  dashed: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  radius: z.number().positive().max(20000000).optional(),
  label: z.boolean().optional(),
  icon: z.enum(["star", "number", "dot"]).optional(),
  route: z
    .strictObject({
      ...routeInput,
      km: z.number().nonnegative(),
      seconds: z.number().nonnegative(),
    })
    .optional(),
};
export function anchor(g: Geometry): XY {
  switch (g.type) {
    case "Point":
      return g.coordinates;
    case "LineString":
      return g.coordinates[0];
    case "MultiLineString":
    case "Polygon":
      return g.coordinates[0][0];
    case "MultiPolygon":
      return g.coordinates[0][0][0];
  }
}
export function analyzePlace(p: Place, others: Place[]) {
  const g = p.geometry;
  if (g?.type === "LineString" || g?.type === "MultiLineString")
    return { km: length({ type: "Feature", geometry: g, properties: {} }) };
  if (p.radius || g?.type === "Polygon" || g?.type === "MultiPolygon") {
    const radius = p.radius;
    return {
      squareMeters: radius ? Math.PI * radius ** 2 : area(g!),
      inside: others
        .filter(
          (q) =>
            q.id !== p.id &&
            !q.radius &&
            (!q.geometry || q.geometry.type === "Point") &&
            (radius
              ? distance([p.lng, p.lat], [q.lng, q.lat], { units: "meters" }) <=
                radius
              : g &&
                (g.type === "Polygon" || g.type === "MultiPolygon") &&
                booleanPointInPolygon([q.lng, q.lat], g)),
        )
        .map((q) => q.id),
    };
  }
  return {};
}
export function featureCollection(places: Place[]) {
  return {
    type: "FeatureCollection" as const,
    features: places.map(({ geometry, id, lat, lng, ...properties }) => ({
      type: "Feature" as const,
      id,
      properties,
      geometry: geometry ?? {
        type: "Point" as const,
        coordinates: [lng, lat] as XY,
      },
    })),
  };
}
// Valhalla's default shape is an encoded polyline with six decimal places.
function decode(shape: string) {
  let at = 0,
    lat = 0,
    lng = 0;
  function delta() {
    let v = 0,
      shift = 0,
      n;
    do {
      if (at >= shape.length || shift > 30) throw Error("路线格式错误");
      n = shape.charCodeAt(at++) - 63;
      if (n < 0 || n > 63) throw Error("路线格式错误");
      v |= (n & 31) << shift;
      shift += 5;
    } while (n >= 32);
    return v & 1 ? ~(v >>> 1) : v >>> 1;
  }
  const result: XY[] = [];
  while (at < shape.length) {
    lat += delta();
    lng += delta();
    result.push([lng / 1e6, lat / 1e6]);
  }
  return result;
}
export const routeServer = "https://valhalla1.openstreetmap.de/route";
export async function planRoute(
  stops: XY[],
  mode: z.infer<typeof routeInput.mode>,
  endpoint = routeServer,
) {
  const params = z.object(routeInput).parse({ stops, mode });
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Client-Id": "luma.bhwa233.com",
    },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      locations: params.stops.map(([lon, lat]) => ({ lon, lat })),
      costing: mode,
      units: "kilometers",
      shape_format: "polyline6",
      directions_type: "none",
    }),
  });
  if (!response.ok) throw Error("路线服务暂不可用");
  const { trip } = z
    .object({
      trip: z.object({
        legs: z
          .array(z.object({ shape: z.string().max(500000) }))
          .length(stops.length - 1),
        summary: z.object({
          length: z.number().nonnegative(),
          time: z.number().nonnegative(),
        }),
      }),
    })
    .parse(await response.json());
  const coordinates = trip.legs.flatMap(({ shape }, i) =>
    decode(shape).slice(i ? 1 : 0),
  );
  return {
    geometry: geometry.parse({ type: "LineString", coordinates }),
    route: { mode, stops, km: trip.summary.length, seconds: trip.summary.time },
  };
}
