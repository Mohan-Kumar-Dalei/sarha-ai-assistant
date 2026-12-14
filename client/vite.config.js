import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  server: {
    port: Number(process.env.SARHA_WEB_PORT) || 5173,
    strictPort: true,
    proxy: { "/api": { target: `http://127.0.0.1:${process.env.SARHA_PORT || 4000}`, ws: true } },
  },
});
