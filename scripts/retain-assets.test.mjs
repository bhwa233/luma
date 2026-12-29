import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  writeFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { retainAssets } from "./retain-assets.mjs";

const mime = {
  js: "text/javascript",
  css: "text/css",
  json: "application/json",
  woff2: "font/woff2",
};
const js = (n) => "assets/view-0000000" + n + ".js";
const css = (n) => "account-assets/style-0000000" + n + ".css";
async function release(t, n, previous) {
  const dir = await mkdtemp(join(tmpdir(), "luma-release-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const folder of ["assets", "account-assets"])
    await mkdir(join(dir, folder));
  const files = {
    [js(n)]: "script" + n,
    [css(n)]: "style" + n,
    "assets/font-abcdefgh.woff2": "font",
    "index.html": "shell" + n,
    "sw.js": "worker" + n,
    "live-grid.js": "grid" + n,
  };
  for (const [path, content] of Object.entries(files))
    await writeFile(join(dir, path), content);
  const releases = await retainAssets(dir, async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.equal(new URL(url).origin, "https://luma.bhwa233.com");
    const path = new URL(url).pathname.slice(1);
    const content = previous[path];
    if (content instanceof Response)
      return new Response(await content.clone().text(), content);
    if (!content) return new Response(null, { status: 404 });
    return new Response(content, {
      headers: { "content-type": mime[path.split(".").pop()] ?? "text/html" },
    });
  });
  const result = {};
  for (const name of await readdir(dir, { recursive: true })) {
    if (!name.includes(".") || name.startsWith(".")) continue;
    result[name] = await readFile(join(dir, name), "utf8");
  }
  for (const path in files) assert.equal(result[path], files[path]);
  assert.deepEqual(
    JSON.parse(result["release-assets.json"]).releases,
    releases,
  );
  return result;
}

test("首次兼容旧清单，跨两次发布保留旧页面的延迟加载模块和账号样式，第三次淘汰", async (t) => {
  let prior = {
    "sw.js": JSON.stringify([
      { url: js(0) },
      { url: "index.html" },
      { url: "assets/../oops-aaaaaaaa.js" },
    ]),
    account: '<link href="/' + css(0) + '">',
    [js(0)]: "script0",
    [css(0)]: "style0",
  };
  for (const n of [1, 2, 3, 4]) {
    prior = await release(t, n, prior);
    for (let i = 0; i <= n; i++) {
      assert.equal(prior[js(i)], i < n - 2 ? undefined : "script" + i);
      assert.equal(prior[css(i)], i < n - 2 ? undefined : "style" + i);
    }
    assert.equal(prior["oops-aaaaaaaa.js"], undefined);
  }
});
test("拒绝摘要不符和 HTML 回退，不覆盖新入口", async (t) => {
  const prior = await release(t, 1, {
    "release-assets.json": '{"releases":[]}',
  });
  prior[js(1)] = "wrong";
  prior[css(1)] = new Response("<html/>", {
    headers: { "content-type": "text/html" },
  });
  const next = await release(t, 2, prior);
  assert.equal(next[js(1)], undefined);
  assert.equal(next[css(1)], undefined);
});
