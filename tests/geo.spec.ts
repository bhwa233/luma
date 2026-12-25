import { expect, test } from "@playwright/test";
import {
  analyzePlace,
  geometry,
  placeSchema,
  publishPoints,
  convertMap,
  mapPoints,
  featureCollection,
} from "../packages/contracts/src/index";

test("空间统计、转换、分享时隐藏图层并剥离途经点和图层 ID", () => {
  const p = placeSchema.parse({ name: "店", id: "p", lat: 1, lng: 1 });
  const area = placeSchema.parse({
    ...p,
    id: "area",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [2, 0],
          [2, 2],
          [0, 2],
          [0, 0],
        ],
      ],
    },
  });
  const hidden = { ...p, id: "q", layerId: "hidden" };
  const road = placeSchema.parse({
    ...p,
    id: "road",
    layerId: "shown",
    geometry: {
      type: "LineString",
      coordinates: [
        [1, 1],
        [1, 2],
      ],
    },
    route: {
      stops: [
        [1, 1],
        [1, 2],
      ],
      mode: "auto",
      km: 110,
      seconds: 123,
    },
  });
  const places = [area, p, hidden, road];
  const layers = [
    { id: "hidden", title: "secret", hidden: true, color: "#ff0000" },
    { id: "shown", title: "A", color: "#112233" },
  ];
  expect(analyzePlace(area, [p, road])).toMatchObject({ inside: ["p"] });
  expect(
    analyzePlace({ ...area, geometry: undefined, radius: 5 }, [p, road]),
  ).toMatchObject({ inside: ["p"] });
  expect(analyzePlace(road, []).km).toBeGreaterThan(110);
  expect(
    geometry.safeParse({
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [2, 0],
          [2, 2],
          [0, 2],
        ],
      ],
    }).success,
  ).toBe(false);
  const { table } = convertMap(
    {
      kind: "note",
      id: "n",
      revision: 0,
      title: "N",
      parent: null,
      doc: {
        type: "doc",
        content: [
          {
            type: "placeMap",
            attrs: { block_id: "m", title: "M", places, layers },
          },
        ],
      },
    },
    "m",
    "t",
  );
  const v = table.views![0];
  const points = mapPoints(table, v);
  expect(featureCollection(points).features[3].geometry).toEqual(road.geometry);
  const data = publishPoints("map", points, v.map!, {});
  expect(data.places).toHaveLength(3);
  expect(data.places[2].color).toBe("#112233");
  expect(JSON.stringify(data)).not.toMatch(/secret|stops|layerId/);
});
