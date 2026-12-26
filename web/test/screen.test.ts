import { expect, it } from "vitest";

const sources = import.meta.glob("../src/**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

// src/components/screen.tsx: absolutely positioned content that escapes a pane makes the page itself scroll.
// (A DialogBox is `fixed`, which holds it as well.)
it("keeps absolutely positioned content inside everything that scrolls", () => {
  const scrolls = Object.entries(sources).flatMap(([file, text]) => [...text.replace(/<DialogBox [^>]*>/g, "").matchAll(/"([^"\n]*\boverflow-y-auto\b[^"\n]*)"/g)].map((m) => ({ file, classes: m[1]!.split(" ") })));
  expect(scrolls.length).toBeGreaterThan(3);
  expect(scrolls.filter((s) => !s.classes.includes("relative")).map((s) => `${s.file}: ${s.classes.join(" ")}`)).toEqual([]);
});
