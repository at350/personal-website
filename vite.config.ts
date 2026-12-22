/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { cloudflareBeacon } from "./scripts/cf-beacon-plugin.mjs";
import { mediaLibrary } from "./scripts/media-library-plugin.mjs";
import { r3fCatalogue } from "./scripts/r3f-catalogue-plugin.mjs";

export default defineConfig({
  base: process.env.VITE_BASE?.trim() || "/",
  plugins: [
    react(),
    r3fCatalogue(),
    mediaLibrary(),
    // Cloudflare Web Analytics prints only when the deploy sets a site token;
    // local builds and forks ship no counter (see README, "Analytics").
    cloudflareBeacon(process.env.CF_BEACON_TOKEN?.trim()),
  ],
  server: {
    port: Number(process.env.PORT) || 5173,
  },
  build: {
    rolldownOptions: {
      output: {
        /* What the entry imports is one script and one stylesheet. Left alone
           the bundler splits off whatever a later chunk also uses: more
           requests ahead of the first paint, and a stylesheet for each piece,
           which reorders the cascade. */
        codeSplitting: { groups: [{ name: "index", tags: ["$initial"] }] },
      },
    },
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
    globals: false,
  },
});
