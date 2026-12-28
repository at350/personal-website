/// <reference types="vite/client" />

declare module "virtual:media-library" {
  export const items: import("@/lib/media/printed").PrintedMedia[];
}

declare module "virtual:light-tables" {
  /** Two tables, each as packTable wrote it. */
  export const packed: string[];
}
