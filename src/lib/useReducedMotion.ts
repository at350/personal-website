import { useState } from "react";

/** The preference as it stood when the component mounted: the same answer
    motion/react's hook gives, without its bundle. */
export function useReducedMotion(): boolean {
  const [reduced] = useState(
    () =>
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false,
  );
  return reduced;
}
