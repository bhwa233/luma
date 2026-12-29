// Both the installed service worker and the online fallback only prepare a
// draft. A fragment keeps the payload out of the subsequent GET and referrers.
export async function receiveShare(request: Request) {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/x-www-form-urlencoded")
  )
    return new Response("仅支持分享文字和链接", { status: 415 });
  const form = new URLSearchParams(await request.text());
  const draft = new URLSearchParams();
  for (const key of ["title", "text", "url"]) {
    const value = form.get(key)?.trim();
    if (value) draft.set(key, value);
  }
  if (draft.toString().length > 60000)
    return new Response("分享内容过长，请缩短后重试", { status: 413 });
  const hash = draft.size ? "/capture?" + draft : "/collect";
  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL("/#" + hash, request.url).href,
      "Cache-Control": "no-store",
    },
  });
}
