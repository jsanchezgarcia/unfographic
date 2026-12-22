import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  root: "extension",
  base: "./",
  plugins: [react()],
  build: {
    outDir: mode === "store" ? "../dist-store" : "../dist-extension",
    emptyOutDir: true,
    modulePreload: false,
    rollupOptions: {
      input: { reader: "extension/reader.html", options: "extension/options.html", welcome: "extension/welcome.html", content: "extension/content.ts", background: "extension/background.ts" },
      output: { entryFileNames: (chunk) => (["content", "background"].includes(chunk.name) ? chunk.name + ".js" : "assets/[name]-[hash].js") },
    },
  },
}));
