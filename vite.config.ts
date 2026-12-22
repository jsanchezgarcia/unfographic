import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { cardTemplate } from "./scripts/card-template";

export default defineConfig({
  plugins: [react(), {
    name: "share-card",
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: "card.bin", source: await cardTemplate() });
    },
  }],
  server: { proxy: { "/api": "http://127.0.0.1:8787" } },
});
