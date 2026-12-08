import { defineConfig } from "vite";

export default defineConfig({
  define: {
    __MOONSHOT__: JSON.stringify((process.env.MOONSHOT ?? "0") === "1"),
  },
  build: { target: "es2022", assetsInlineLimit: 0 },
  worker: { format: "es" },
});
