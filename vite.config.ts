/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { cloudflareBeacon } from "./scripts/cf-beacon-plugin.mjs";
import { bootScript } from "./scripts/boot-plugin.mjs";
import { lightTables } from "./scripts/light-tables-plugin.mjs";
import { mediaLibrary } from "./scripts/media-library-plugin.mjs";
import { pageUnits } from "./scripts/page-units-plugin.mjs";
import { r3fCatalogue } from "./scripts/r3f-catalogue-plugin.mjs";
/* Edits html-to-image in node_modules before anything reads it. Installing runs
   no scripts (.npmrc), so every way in, dev, build and tests, does it here. */
import "./scripts/patch-html-to-image.mjs";

export default defineConfig({
  base: process.env.VITE_BASE?.trim() || "/",
  plugins: [
    react(),
    r3fCatalogue(),
    mediaLibrary(),
    lightTables(),
    /* Phones and the linear reader run on the entry alone; the book is the one
       view with code of its own. Fonts and pictures depend on the page, not
       the view, so each printed page asks for its own (src/prerender/entry). */
    bootScript({
      book: [
        "src/routes/BookView.tsx",
        "src/book3d/StageCanvas.tsx",
        { later: "src/book3d/lightTables.ts" },
      ],
    }),
    // Cloudflare Web Analytics prints only when the deploy sets a site token;
    // local builds and forks ship no counter (see README, "Analytics").
    cloudflareBeacon(process.env.CF_BEACON_TOKEN?.trim()),
  ],
  css: {
    postcss: { plugins: [pageUnits()] },
  },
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
