import { organizationName } from "../config";
import { html, Html } from "./html";

// The pages the Worker renders itself: the sign-in's messages, the OAuth consent, turning a feature on, and
// the pairing approval. One card per step, no scripts, in the app's colors (web/src/index.css).
const STYLE = `
:root {
  color-scheme: light dark;
  --bg: #f5f7f9;
  --panel: #ffffff;
  --line: #dde3e8;
  --input: #c3ccd4;
  --ink: #17212b;
  --muted: #55636f;
  --action: #1f5687;
  --action-ink: #ffffff;
  --alert: #a8232b;
  --focus: #2f7fd1;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #161c22;
    --panel: #1f272f;
    --line: #34404b;
    --input: #4a5865;
    --ink: #e4e9ee;
    --muted: #9aa8b5;
    --action: #9cc3e8;
    --action-ink: #0f1a24;
    --alert: #f08a8f;
    --focus: #7db7f0;
  }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic UI", Meiryo, system-ui, sans-serif;
  font-size: 14px;
  line-height: 1.65;
}
main { max-width: 36rem; margin: 0 auto; padding: 2rem 1rem 3rem; }
h1 { font-size: 1.125rem; line-height: 1.45; margin: 0 0 .75rem; }
p { margin: 0 0 .75rem; }
a { color: var(--action); text-underline-offset: .2em; }
code { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: .9em; overflow-wrap: anywhere; }
button {
  min-height: 2.25rem;
  padding: .3rem 1rem;
  border: 1px solid var(--action);
  border-radius: .375rem;
  background: var(--action);
  color: var(--action-ink);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
button.quiet { border-color: var(--input); background: transparent; color: var(--ink); }
button:hover { filter: brightness(1.08); }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
label { display: block; margin: 0 0 .75rem; font-weight: 600; }
input[type=text] {
  display: block;
  width: 100%;
  margin-top: .25rem;
  padding: .4rem .6rem;
  border: 1px solid var(--input);
  border-radius: .375rem;
  background: var(--panel);
  color: var(--ink);
  font: inherit;
  font-size: 16px;
}
form { margin: 0; }
fieldset { margin: 0 0 .75rem; padding: .75rem .9rem .25rem; border: 1px solid var(--line); border-radius: .5rem; }
legend { padding: 0 .3rem; font-weight: 600; }
label.choice { display: flex; align-items: center; gap: .5rem; margin-bottom: .5rem; font-weight: 400; }
.masthead { margin-bottom: 1rem; font-weight: 700; }
.masthead a { color: var(--ink); text-decoration: none; }
.back { display: inline-block; margin-bottom: .75rem; }
.card { padding: 1.25rem; background: var(--panel); border: 1px solid var(--line); border-radius: .5rem; }
.card > :last-child { margin-bottom: 0; }
.hint { color: var(--muted); font-size: .8125rem; }
.error { color: var(--alert); font-weight: 600; }
.actions { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: 1rem; }
@media (max-width: 47.99rem) {
  main { padding-top: 1rem; }
  button { min-height: 2.75rem; }
}
`;

/** The way back to the app, named after the organization. */
export function masthead(env: Env): Html {
  return html`<header class="masthead"><a href="/">Heddleway · ${organizationName(env)}</a></header>`;
}

export function page(title: string, body: Html, headers?: HeadersInit, status = 200): Response {
  const document = html`<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#24425e">
<link rel="apple-touch-icon" href="/assets/icon-180.png">
<style>${new Html(STYLE)}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
  const h = new Headers(headers);
  h.set("content-type", "text/html; charset=utf-8");
  h.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; manifest-src 'self'; img-src 'self'; form-action 'self' https:; frame-ancestors 'none'");
  h.set("x-frame-options", "DENY");
  h.set("cache-control", "no-store");
  return new Response(document.value, { status, headers: h });
}
