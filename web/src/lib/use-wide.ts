import { useSyncExternalStore } from "react";

// Where a list and its detail fit side by side: Tailwind's `lg`.
const QUERY = "(min-width: 64rem)";

export function useWide(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(QUERY);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => matchMedia(QUERY).matches,
  );
}
