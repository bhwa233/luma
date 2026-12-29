import { useLayoutEffect, useState } from "react";

const key = "luma-account-theme";
const media = matchMedia("(prefers-color-scheme: dark)");
export type Mode = "system" | "light" | "dark";

function saved(): Mode {
  try {
    const value = localStorage.getItem(key);
    if (value === "light" || value === "dark") return value;
  } catch {
    // A blocked storage API should not prevent sign-in.
  }
  return "system";
}

export function useAppearance() {
  const [mode, setMode] = useState(saved);
  const [systemDark, setDark] = useState(media.matches);
  const dark = mode === "dark" || (mode === "system" && systemDark);
  useLayoutEffect(() => {
    const sync = () => setDark(media.matches);
    const storage = (e: StorageEvent) => {
      if (!e.key || e.key === key) setMode(saved());
    };
    sync();
    media.addEventListener("change", sync);
    window.addEventListener("storage", storage);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("storage", storage);
    };
  }, []);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  function select(next: Mode) {
    setMode(next);
    try {
      localStorage.setItem(key, next);
    } catch {
      /* Keep the in-memory preference. */
    }
  }
  return { mode, dark, select };
}
