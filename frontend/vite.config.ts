import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // In development (npm run dev), proxy /api to the Go backend.
    // In production the Docker nginx does this — no Vite involved.
    proxy: { "/api": process.env.BACKEND_URL ?? "http://localhost:11110" },
  },
});
