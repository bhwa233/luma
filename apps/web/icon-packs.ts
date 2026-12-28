// The picker loads these immutable JSON assets on demand. Never include the
// full SVG libraries in the editor, Worker, or PWA installation manifest.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Plugin } from "vite";
import { iconGroups } from "./src/iconCatalog";

const pkg = createRequire(import.meta.url);
const read = (path: string) =>
  readFileSync(new URL("./node_modules/" + path, import.meta.url), "utf8");
const catalog = Object.values(iconGroups).flat();
type Emoji = {
  label: string;
  emoji: string;
  hexcode: string;
  tags?: string[];
  skins?: Emoji[];
  group?: number;
  order?: number;
};
function generate() {
  const { pinyin } = pkg("pinyin-pro");
  const names = new Map<string, string>();
  const abbr = (text: string) => {
    let value = names.get(text);
    if (value === undefined) {
      const words: string[] = pinyin(text, {
        toneType: "none",
        type: "array",
        nonZh: "removed",
      });
      value = words.join("") + " " + words.map((v) => v[0]).join("");
      names.set(text, value);
    }
    return value;
  };
  const line: Record<string, string> = {},
    solid: Record<string, string> = {},
    duo: Record<string, string> = {},
    brands: Record<string, string> = {};
  const index: string[][] = [];
  const tokens = (s: string) =>
    s
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .split(/[\s-]+/);
  const en = new Map(
    (pkg("emojibase-data/en/data.json") as Emoji[]).map((e) => [e.hexcode, e]),
  );
  const zh: Emoji[] = pkg("emojibase-data/zh/data.json");
  const translations = new Map<string, string>();
  for (const e of zh) {
    const name = en.get(e.hexcode)?.label.toLowerCase();
    if (name) translations.set(name, e.label);
  }
  const labels = new Map(
    Object.entries({
      Landmark: "地标建筑",
      ForkKnife: "餐厅餐具",
      BowlFood: "餐食",
      PersonSimpleBike: "骑自行车",
      PersonSimpleRun: "跑步",
      RoadHorizon: "公路",
      MapTrifold: "折叠地图",
      CastleTurret: "城堡",
      ListChecks: "任务清单",
      HardDrive: "硬盘服务器",
      Route: "路线",
      Cherry: "樱桃",
    }),
  );
  function add(
    type: string,
    key: string,
    name: string,
    words: string[],
    color = "",
  ) {
    const parts = tokens(name);
    const translated = [
      ...new Set(
        [name.toLowerCase(), ...parts]
          .map((k) => translations.get(k))
          .filter(Boolean),
      ),
    ].join(" ");
    const old = catalog.find(([id, emoji]) =>
      type === "emoji"
        ? key === emoji
        : type !== "brand" && id.toLowerCase() === name.toLowerCase(),
    );
    const title =
      type === "brand"
        ? name
        : labels.get(key) ||
          old?.[2] ||
          words.find((v) => /[\u4e00-\u9fff]/.test(v)) ||
          translated ||
          name;
    const search = [
      ...new Set([
        name,
        parts.join(" "),
        translated,
        title,
        ...words,
        ...[title, translated, ...words]
          .filter((v) => /[\u4e00-\u9fff]/.test(v))
          .map(abbr),
      ]),
    ]
      .join(" ")
      .toLowerCase();
    index.push([type, key, name, title, search.replaceAll("ü", "v"), color]);
  }
  for (const e of zh
    .filter((e) => e.order != null)
    .sort((a, b) => a.order! - b.order!)) {
    const english = en.get(e.hexcode);
    for (const v of [e, ...(e.skins ?? [])]) {
      if (v.emoji.length <= 16)
        add("emoji", v.emoji, english?.label || e.label, [
          v.label,
          ...(e.tags ?? []),
          ...(english?.tags ?? []),
          "group" + e.group,
        ]);
    }
  }
  for (const [name, component] of Object.entries(pkg("lucide-react").icons)) {
    const svg = renderToStaticMarkup(
      createElement(component as React.ElementType),
    );
    line[name] = svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>"));
    add("line", name, name, []);
  }
  for (const { name, pascal_name, tags, categories } of pkg(
    "@phosphor-icons/core",
  ).icons) {
    for (const [style, store] of [
      ["fill", solid],
      ["duotone", duo],
    ] as const) {
      const svg = read(
        "@phosphor-icons/core/assets/" +
          style +
          "/" +
          name +
          "-" +
          style +
          ".svg",
      );
      store[pascal_name] = svg.slice(
        svg.indexOf(">") + 1,
        svg.lastIndexOf("</svg>"),
      );
    }
    add("ph", pascal_name, pascal_name, [...tags, ...categories]);
  }
  for (const { title, slug, hex, path } of Object.values(
    pkg("simple-icons"),
  ) as { title: string; slug: string; hex: string; path: string }[]) {
    brands[slug] = path;
    add("brand", slug, title, [slug], hex);
  }
  return { index, line, solid, duo, brands };
}
export function iconPacks(): Plugin {
  const assets = new Map<string, string>();
  const urls: Record<string, string> = {};
  for (const [id, data] of Object.entries(generate())) {
    const source = JSON.stringify(data);
    const path =
      "assets/icons-" +
      id +
      "-" +
      createHash("sha256").update(source).digest("hex").slice(0, 16) +
      ".json";
    assets.set(path, source);
    urls[id] = "/" + path;
  }
  return {
    name: "luma-icons",
    config() {
      return { define: { __ICON_PACKS__: JSON.stringify(urls) } };
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const asset = assets.get(req.url?.slice(1) ?? "");
        if (!asset) return next();
        res.setHeader("Content-Type", "application/json");
        res.end(asset);
      });
    },
    generateBundle() {
      for (const [fileName, source] of assets)
        this.emitFile({ type: "asset", fileName, source });
    },
  };
}
