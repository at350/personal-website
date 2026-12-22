/// <reference types="vite/client" />

declare module "virtual:media-library" {
  export const items: import("@/lib/media/printed").PrintedMedia[];
}
