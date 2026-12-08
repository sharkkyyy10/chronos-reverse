import { defineConfig } from "vite";

export default defineConfig({
  define: {
    __MOONSHOT__: JSON.stringify((process.env.MOONSHOT ?? "1") === "1"), // on by default: its acceptance checks pass
  },
  build: { target: "es2022", assetsInlineLimit: 0 },
  worker: { format: "es" },
});
