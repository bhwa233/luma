import { HOME_BOARD_ID } from "@luma/contracts/home-id";
export function pageRoute(hash: string) {
  const id = hash
    .slice(1)
    .split(/\/(?:block|view|relationships)\//)[0]
    .replace(/^memo=/, "");
  return !id || id === HOME_BOARD_ID ? "/desk" : id;
}
