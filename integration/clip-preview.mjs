import assert from "node:assert/strict";
import { createRequire } from "node:module";
const runtime = createRequire(
  createRequire(import.meta.url).resolve(
    "../apps/worker/node_modules/wrangler/package.json",
  ),
);
const { Miniflare, convertV4MiniflareOptions } = runtime("miniflare");
const { build } = runtime("esbuild");
const script = await build({
  stdin: {
    contents: `
 import {resolvePreview} from "./apps/worker/src/clip-preview";
 export default {async fetch(r){
 const {url,responses}=await r.json();
 const visited=[];
 const result=await resolvePreview(url,async(target,init)=>{
 visited.push(target);
 const mock=responses[visited.length-1];
 if(!mock)throw Error("unexpected request");
 if(mock.location)return new Response(null,{status:302,headers:{Location:mock.location}});
 return typeof mock==="string"?new Response(mock,{headers:{"content-type":"text/html"}}):Response.json(mock)
 });
 return Response.json({visited,result});
 }}`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
});
const mf = new Miniflare(
  convertV4MiniflareOptions({
    name: "preview",
    modules: [
      {
        type: "ESModule",
        path: "preview.mjs",
        contents: script.outputFiles[0].text,
      },
    ],
    compatibilityDate: "2026-06-01",
  }),
);
const run = async (url, ...responses) =>
  (
    await mf.dispatchFetch("https://worker.test/", {
      method: "POST",
      body: JSON.stringify({ url, responses }),
    })
  ).json();
try {
  for (const url of [
    "https://mp.weixin.qq.com/s/abc",
    "https://127.0.0.1/a",
    "https://blog.dev/?access_token=abc",
    "https://host.local/a",
    "https://guest:password@host.dev/",
  ])
    assert.deepEqual((await run(url)).visited, []);
  assert.equal(
    (
      await run("https://b23.tv/demo", {
        location: "https://mp.weixin.qq.com/s/a",
      })
    ).visited.length,
    1,
  );
  const b = await run(
    "https://b23.tv/demo",
    { location: "https://www.bilibili.com/video/BV1xx411c7mD" },
    {
      data: {
        title: "Test",
        duration: 756,
        pic: "http://i0.hdslb.com/a.jpg",
        owner: { name: "作者" },
      },
    },
  );
  assert.equal(b.result.duration, 756);
  assert.equal(b.result.images[0], "https://i0.hdslb.com/a.jpg");
  const x = await run("https://x.com/demo/status/123456?s=20", {
    tweet: {
      author: { name: "Author", screen_name: "a" },
      text: "hello",
      media: { all: [{ type: "photo", url: "https://pbs.twimg.com/pic" }] },
    },
  });
  assert.deepEqual(x.visited, ["https://api.fxtwitter.com/status/123456"]);
  assert.equal(x.result.description, "hello");
  assert.equal(
    (
      await run("https://youtu.be/M7lc1UVf-VE", {
        title: "Film",
        author_name: "Director",
      })
    ).result.author,
    "Director",
  );
  assert.equal(
    (
      await run("https://m.weibo.cn/status/123456", {
        user: { screen_name: "小明" },
        text_raw: "一条微博",
      })
    ).result.description,
    "一条微博",
  );
  assert.deepEqual(
    (
      await run(
        "https://weibo.com/123/abc",
        {},
        {},
        "<title>Sina Visitor System</title>",
      )
    ).result,
    {},
  );
  assert.equal(
    (
      await run(
        "https://mapp.api.weibo.cn/fx/abc.html",
        { location: "https://m.weibo.cn/status/123456" },
        {},
        { data: { user: { screen_name: "小明" }, text_raw: "移动版" } },
      )
    ).result.description,
    "移动版",
  );
  const web = await run(
    "https://blog.dev/posts/a",
    '<title>test</title><meta property="og:image" content="/cover.png"><meta property="og:description" content="excerpt">',
  );
  assert.equal(web.result.description, "excerpt");
  assert.equal(web.result.images[0], "https://blog.dev/cover.png");
  console.log("Worker preview fixtures passed");
} finally {
  await mf.dispose();
}
