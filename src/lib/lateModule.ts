import { useSyncExternalStore } from "react";

/** The code of a view, loaded on its own and rendered the moment it arrives.
    Returns a hook that gives the module, or null until it is here.

    `React.lazy` does this through Suspense, but React keeps a Suspense
    fallback up for 300 ms before it shows what replaces it, however soon the
    code is there. That suits a fallback that would only flash. Ours looks the
    same as what follows it, so for this site it was a plain delay.

    As with `React.lazy`, the download starts on the first render that needs
    it, and a failed one throws where the view would have been. */
export function lateModule<T extends object>(load: () => Promise<T>): () => T | null {
  let outcome: { module: T } | { error: unknown } | null = null;
  let started = false;
  const listeners = new Set<() => void>();

  const settle = (result: { module: T } | { error: unknown }) => {
    outcome = result;
    listeners.forEach((notify) => notify());
  };
  const start = () => {
    if (started) return;
    started = true;
    load().then(
      (module) => settle({ module }),
      (error: unknown) => settle({ error }),
    );
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const read = () => outcome;

  return function useLateModule() {
    start();
    const current = useSyncExternalStore(subscribe, read, read);
    if (!current) return null;
    if ("error" in current) throw current.error;
    return current.module;
  };
}
