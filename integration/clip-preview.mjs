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
 const {url,responses,routes}=await r.json();
 const visited=[];
 const headers=[];
 const result=await resolvePreview(url,async(target,init)=>{
 visited.push(target);
 headers.push(init?.headers||{});
 const mock=routes ? routes[target] : responses[visited.length-1];
 if(mock===undefined)return new Response("not found",{status:404});
 if(mock.location)return new Response(null,{status:302,headers:{Location:mock.location}});
 if(mock.status)return new Response(typeof mock.body==="string"?mock.body:JSON.stringify(mock.body??""),{status:mock.status,headers:{"content-type":mock.type||"text/plain"}});
 return typeof mock==="string"?new Response(mock,{headers:{"content-type":"text/html"}}):Response.json(mock)
 });
 return Response.json({visited,headers,result});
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
const runRoutes = async (url, routes) =>
  (
    await mf.dispatchFetch("https://worker.test/", {
      method: "POST",
      body: JSON.stringify({ url, routes }),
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
  assert.ok(
    !web.headers[0].Accept.includes("application/json"),
    "HTML page fetch must not request application/json",
  );

  // GitHub Repo via REST API + README
  const ghRepo = await runRoutes("https://github.com/Murchey/inkqilin-ledger", {
    "https://api.github.com/repos/Murchey/inkqilin-ledger": {
      full_name: "Murchey/inkqilin-ledger",
      owner: { login: "Murchey" },
      description: "一个开源简洁的记账软件",
      stargazers_count: 37,
      forks_count: 4,
      language: "Kotlin",
    },
    "https://raw.githubusercontent.com/Murchey/inkqilin-ledger/HEAD/README.md": {
      status: 200,
      type: "text/plain",
      body: "# 墨麒麟记账\n\n![badge](https://img.shields.io/badge.svg)\n\n本地优先的开源记账应用。",
    },
  });
  assert.equal(ghRepo.result.title, "Murchey/inkqilin-ledger");
  assert.equal(ghRepo.result.description, "一个开源简洁的记账软件");
  assert.equal(
    ghRepo.result.images[0],
    "https://opengraph.githubassets.com/1/Murchey/inkqilin-ledger",
  );
  assert.deepEqual(ghRepo.result.github, {
    kind: "repo",
    repo: "Murchey/inkqilin-ledger",
    stars: 37,
    forks: 4,
    language: "Kotlin",
    readme: "墨麒麟记账\n\n本地优先的开源记账应用。",
  });

  // GitHub Repo API rate-limit (403) fallback to HTML + sidebarAboutData + README
  const ghFallback = await runRoutes(
    "https://github.com/Murchey/inkqilin-ledger",
    {
      "https://api.github.com/repos/Murchey/inkqilin-ledger": {
        status: 403,
        type: "application/json",
        body: { message: "API rate limit exceeded" },
      },
      "https://raw.githubusercontent.com/Murchey/inkqilin-ledger/HEAD/README.md":
        {
          status: 200,
          type: "text/plain",
          body: "# InkQilin\n\nREADME 正文内容",
        },
      "https://github.com/Murchey/inkqilin-ledger":
        '<meta property="og:title" content="GitHub - Murchey/inkqilin-ledger: 开源记账"><meta property="og:description" content="开源记账 - Murchey/inkqilin-ledger"><meta property="og:image" content="https://opengraph.githubassets.com/abc/Murchey/inkqilin-ledger"><script>{"sidebarAboutData":{"description":"本地优先记账","stargazerCount":37,"forksCount":4}}</script>',
    },
  );
  assert.equal(ghFallback.result.title, "Murchey/inkqilin-ledger");
  assert.equal(ghFallback.result.description, "本地优先记账");
  assert.equal(
    ghFallback.result.images[0],
    "https://opengraph.githubassets.com/abc/Murchey/inkqilin-ledger",
  );
  assert.equal(ghFallback.result.github.stars, 37);
  assert.equal(ghFallback.result.github.forks, 4);
  assert.equal(ghFallback.result.github.readme, "InkQilin\n\nREADME 正文内容");

  // GitHub Issue (API) & PR (HTML fallback on 403)
  const ghIssue = await runRoutes(
    "https://github.com/cloudflare/workers-sdk/issues/1",
    {
      "https://api.github.com/repos/cloudflare/workers-sdk/issues/1": {
        title: "wrangler dev",
        state: "closed",
        user: { login: "threepointone" },
        body: "Parent issue for `wrangler dev`.",
      },
    },
  );
  assert.equal(ghIssue.result.title, "wrangler dev");
  assert.equal(ghIssue.result.author, "@threepointone");
  assert.deepEqual(ghIssue.result.github, {
    kind: "issue",
    repo: "cloudflare/workers-sdk",
    number: 1,
    state: "closed",
  });

  const ghPrFallback = await runRoutes(
    "https://github.com/cloudflare/workers-sdk/pull/100",
    {
      "https://api.github.com/repos/cloudflare/workers-sdk/pulls/100": {
        status: 403,
        type: "application/json",
        body: { message: "rate limit" },
      },
      "https://github.com/cloudflare/workers-sdk/pull/100":
        '<meta property="og:title" content="remove polyfill · Pull Request #100 · cloudflare/workers-sdk"><meta property="og:description" content="PR excerpt"><script>{"merged":true,"state":"MERGED"}</script>',
    },
  );
  assert.equal(ghPrFallback.result.title, "remove polyfill");
  assert.deepEqual(ghPrFallback.result.github, {
    kind: "pr",
    repo: "cloudflare/workers-sdk",
    number: 100,
    state: "merged",
  });

  // GitHub Release (API)
  const ghRelease = await runRoutes(
    "https://github.com/Murchey/inkqilin-ledger/releases/tag/V1.8.3",
    {
      "https://api.github.com/repos/Murchey/inkqilin-ledger/releases/tags/V1.8.3":
        {
          name: "V1.8.3",
          tag_name: "V1.8.3",
          prerelease: false,
          draft: false,
          author: { login: "Murchey" },
          body: "## 更新内容\n- 修复同步",
        },
    },
  );
  assert.equal(ghRelease.result.title, "V1.8.3");
  assert.deepEqual(ghRelease.result.github, {
    kind: "release",
    repo: "Murchey/inkqilin-ledger",
    tag: "V1.8.3",
    state: "published",
  });

  // GitHub README blob
  const ghReadme = await runRoutes(
    "https://github.com/Murchey/inkqilin-ledger/blob/main/README.md",
    {
      "https://raw.githubusercontent.com/Murchey/inkqilin-ledger/main/README.md":
        {
          status: 200,
          type: "text/plain",
          body: "# 墨麒麟记账\n\n详细说明文档",
        },
      "https://api.github.com/repos/Murchey/inkqilin-ledger": {
        status: 403,
        type: "application/json",
        body: { message: "rate limit" },
      },
    },
  );
  assert.equal(ghReadme.result.title, "Murchey/inkqilin-ledger · README.md");
  assert.equal(ghReadme.result.github.kind, "readme");
  assert.equal(ghReadme.result.github.readme, "墨麒麟记账\n\n详细说明文档");

  // Reserved GitHub paths must not hit repo API
  const ghReserved = await runRoutes("https://github.com/settings/profile", {
    "https://github.com/settings/profile": "<title>GitHub Settings</title>",
  });
  assert.deepEqual(ghReserved.visited, ["https://github.com/settings/profile"]);
  assert.equal(ghReserved.result.github, undefined);

  console.log("Worker preview fixtures passed");
} finally {
  await mf.dispose();
}
