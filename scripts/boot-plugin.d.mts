import type { Plugin, Rolldown } from "vite";
export const BOOT_START: "<!--boot:start-->";
export const BOOT_END: "<!--boot:end-->";
export type Preload = [href: string, as: "script" | "style", low?: 1];
export type Want = string | { later: string };
export type Views = Partial<Record<"book" | "single" | "reader", Want[]>>;
export function compileBoot(preloads: Record<string, Preload[]>): Promise<string>;
export function viewPreloads(
  bundle: Rolldown.OutputBundle,
  base: string,
  views: Views,
): Record<string, Preload[]>;
export function bootScript(views: Views): Plugin;
