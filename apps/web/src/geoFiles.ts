import {
  anchor,
  featureCollection,
  geometry,
  placeData,
  type Place,
} from "@luma/contracts";
import { download } from "./download";

function planar(a: unknown): unknown {
  if (!Array.isArray(a)) throw Error();
  return typeof a[0] === "number" ? a.slice(0, 2) : a.map(planar);
}
export async function readGeography(f: File) {
  const text = await f.text();
  let data;
  if (/\.(gpx|kml)$/i.test(f.name)) {
    if (/<!DOCTYPE/i.test(text)) throw Error();
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.querySelector("parsererror")) throw Error();
    const { gpx, kml } = await import("@tmcw/togeojson");
    data = /\.kml$/i.test(f.name) ? kml(doc) : gpx(doc);
  } else data = JSON.parse(text);
  const items = data.type === "FeatureCollection" ? data.features : [data];
  if (!Array.isArray(items) || items.length > 1000) throw Error();
  return items.map((v, i) => {
    const g = v.type === "Feature" ? v.geometry : v;
    const shape = geometry.parse({
      type: g.type,
      coordinates: planar(g.coordinates),
    });
    const [lng, lat] = anchor(shape),
      p = v.properties ?? {};
    return placeData.parse({
      ...p,
      name: p.name || f.name.slice(0, 90) + " " + (i + 1),
      note: p.note ?? p.description ?? p.desc ?? "",
      geometry: shape.type === "Point" ? undefined : shape,
      lat,
      lng,
      layerId: undefined,
      color: /^#[a-f0-9]{6}$/i.test(p.color) ? p.color : undefined,
    });
  });
}

function gpxFile(places: Place[]) {
  const ns = "http://www.topografix.com/GPX/1/1";
  const doc = document.implementation.createDocument(ns, "gpx"),
    root = doc.documentElement;
  root.setAttribute("creator", "Luma");
  root.setAttribute("version", "1.1");
  function child(parent: Element, tag: string, text?: string) {
    const el = doc.createElementNS(ns, tag);
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function point(parent: Element, tag: string, [lng, lat]: number[]) {
    const el = child(parent, tag);
    el.setAttribute("lat", String(lat));
    el.setAttribute("lon", String(lng));
    return el;
  }
  const features = featureCollection(places).features;
  for (const { geometry: g, properties: p } of features) {
    if (g.type === "Point")
      child(point(root, "wpt", g.coordinates), "name", p.name);
  }
  for (const { geometry: g, properties: p } of features) {
    if (g.type === "Point") continue;
    const track = child(root, "trk");
    child(track, "name", p.name);
    const lines =
      g.type === "LineString"
        ? [g.coordinates]
        : g.type === "MultiPolygon"
          ? g.coordinates.flat()
          : g.coordinates;
    for (const line of lines) {
      const segment = child(track, "trkseg");
      for (const v of line) point(segment, "trkpt", v);
    }
  }
  return new XMLSerializer().serializeToString(doc);
}
export async function exportGeography(
  name: string,
  places: Place[],
  format: string,
) {
  const data = featureCollection(places);
  const text =
    format === "gpx"
      ? gpxFile(places)
      : format === "kml"
        ? (await import("@placemarkio/tokml")).toKML(data)
        : JSON.stringify(data);
  download(
    name + "." + format,
    text,
    format === "geojson" ? "application/geo+json" : "application/xml",
  );
}
