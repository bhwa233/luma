import { test, expect } from "@playwright/test";
import { Contributions } from "../apps/web/src/contributions";
test("扩展权限、命令和释放", () => {
  const host = new Contributions();
  const addon = {
    id: "test",
    permissions: ["resource:write" as const],
    commands: [
      {
        id: "rename",
        slot: "page.more" as const,
        label: "Rename",
        action: "rename" as const,
      },
    ],
  };
  expect(() => host.install(addon, [])).toThrow(/permission/);
  const handle = host.install(addon, ["resource:write"]);
  let calls = 0;
  const actions = {
    rename() {
      calls++;
    },
    history() {},
    trash() {},
  };
  host.run("rename", actions);
  expect(calls).toBe(1);
  handle.dispose();
  expect(() => host.run("rename", actions)).toThrow(/Unknown/);
});
