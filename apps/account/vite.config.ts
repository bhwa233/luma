import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  plugins: [react(), tailwind()],
  resolve: { dedupe: ["react", "react-dom", "@base-ui/react"] },
  server: {
    proxy: {
      "/api": {
        target: process.env.LUMA_ACCOUNT_API ?? "http://localhost:8787",
      },
    },
  },
  build: {
    outDir: "../web/dist",
    emptyOutDir: false,
    assetsDir: "account-assets",
    rollupOptions: {
      input: fileURLToPath(new URL("./account.html", import.meta.url)),
    },
  },
});
