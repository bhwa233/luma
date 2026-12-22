import { parseSources } from "@luma/contracts/migration";
self.onmessage = async ({
  data,
}: {
  data: { files: File[]; paths: string[]; parent: string | null };
}) => {
  try {
    if (data.files.reduce((sum, f) => sum + f.size, 0) > 64 * 1024 * 1024)
      throw Error("size");
    const sources = await Promise.all(
      data.files.map(async (f, i) => ({
        path: data.paths[i],
        bytes: new Uint8Array(await f.arrayBuffer()),
      })),
    );
    self.postMessage({ plan: await parseSources(sources, data.parent) });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
