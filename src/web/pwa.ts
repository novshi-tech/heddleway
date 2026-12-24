import { organizationName } from "../config";
import { features } from "../features";
import { hasApp } from "./app";

// The gateway's pages as an installable app (docs/adr/0010). Pages stay server-rendered; a service
// worker shows the last copy of a feature's page at once and swaps in the fresh one when it arrives,
// so a page someone opens many times a day appears without waiting for the server. Only the
// signed-in user's own feature pages (`/features/<name>/...`) are kept; signing out clears them
// (Clear-Site-Data on /logout).

export const SW_PATH = "/sw.js";
export const MANIFEST_PATH = "/manifest.webmanifest";
export const PWA_JS_PATH = "/assets/pwa.js";
export const ICON_PATH = /^\/assets\/icon-(180|192|512)\.png$/;

// Bump when the worker's caching changes in a way old copies must not survive.
const CACHE = "pages-v1";

const SW_JS = `
const CACHE = ${JSON.stringify(CACHE)};
const PAGE = /^\\/features\\/[a-z0-9][a-z0-9-]*(?:\\/[A-Za-z0-9_\\/-]+)?$/;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

function keep(url) {
  return url.origin === self.location.origin && url.search === "" && PAGE.test(url.pathname) && !/\\/(consent|disable)$/.test(url.pathname);
}

function html(response) {
  return response.ok && !response.redirected && (response.headers.get("content-type") || "").startsWith("text/html");
}

// Fetch the page again and keep it. A redirect means the session is gone (the gateway sends the user to /login).
async function revalidate(url, client) {
  const response = await fetch(url, { credentials: "same-origin", redirect: "manual", cache: "no-store" });
  if (response.type === "opaqueredirect") {
    if (client) client.postMessage({ type: "signed-out" });
    return;
  }
  if (!html(response)) return;
  await (await caches.open(CACHE)).put(url, response);
  if (client) client.postMessage({ type: "updated", url });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  url.hash = "";
  if (!keep(url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(url.href);
    if (hit) {
      event.waitUntil((async () => {
        const client = event.resultingClientId ? await self.clients.get(event.resultingClientId) : null;
        await revalidate(url.href, client).catch(() => {});
      })());
      return hit;
    }
    const response = await fetch(request);
    if (html(response)) event.waitUntil(cache.put(url.href, response.clone()));
    return response;
  })());
});

// The page asks for a fresh copy when it comes back to the front.
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "refresh" || typeof data.url !== "string") return;
  const url = new URL(data.url);
  url.hash = "";
  if (!keep(url)) return;
  event.waitUntil(revalidate(url.href, event.source).catch(() => {}));
});
`;

const PWA_JS = `
// The top bar's menu closes when the user taps elsewhere.
document.addEventListener("click", (event) => {
  for (const menu of document.querySelectorAll("details.menu[open]")) if (!menu.contains(event.target)) menu.open = false;
});
// Forms that post in place (docs/adr/0014). A form marked data-async is sent with fetch instead of
// reloading the page: the rows it decides ([data-key]: the row of the pressed button, or the rows
// whose checkbox is ticked) disappear at once, the posts go out one after another in the background,
// and a failure brings the rows back. When nothing is left to send, the page is fetched again and
// kept as the worker's copy. Without this script the form posts as usual.
(() => {
  const queue = [];
  const done = new Set();
  let busy = false;
  let idle = null;
  let toast = null;
  const here = () => location.href.split("#")[0];
  function say(text, error, link) {
    if (!toast) {
      toast = document.createElement("p");
      toast.className = "toast";
      toast.setAttribute("role", "status");
      document.body.append(toast);
    }
    toast.replaceChildren(text);
    if (link) {
      const a = document.createElement("a");
      a.href = link.href;
      a.textContent = link.text;
      toast.append(" ", a);
    }
    toast.classList.toggle("error", !!error);
    toast.hidden = !text;
  }
  const ticked = () => !!document.querySelector("form[data-async] input[type=checkbox]:checked");
  function recount() {
    for (const count of document.querySelectorAll("[data-count-for]")) {
      const list = document.getElementById(count.getAttribute("data-count-for"));
      if (list) count.textContent = String(list.querySelectorAll(":scope > [data-key]:not([hidden])").length);
    }
  }
  function hide(keys) {
    for (const row of document.querySelectorAll("[data-key]")) if (keys.has(row.getAttribute("data-key"))) row.hidden = true;
    recount();
  }
  function show(keys) {
    for (const row of document.querySelectorAll("[data-key]")) if (keys.has(row.getAttribute("data-key"))) row.hidden = false;
    recount();
  }
  function status() {
    const waiting = queue.length + (busy ? 1 : 0);
    if (waiting > 0) say("保存しています… " + waiting);
    else say("保存しました");
  }
  // Ask for the server's view. Not while the user is ticking rows for a bulk decision: the swap would clear the ticks.
  async function settle() {
    if (busy || queue.length > 0) return;
    if (ticked()) {
      idle = setTimeout(settle, 1200);
      return;
    }
    // Fetch the page itself rather than through the worker: this response is known to come after the
    // last post, so only it may clear the decided rows. Keep it as the worker's copy too.
    try {
      const url = here();
      const response = await fetch(url, { credentials: "same-origin", cache: "no-store", redirect: "manual" });
      if (!response.ok || !(response.headers.get("content-type") || "").startsWith("text/html")) return;
      const text = await response.clone().text();
      if ("caches" in window) caches.open(${JSON.stringify(CACHE)}).then((cache) => cache.put(url, response)).catch(() => {});
      const page = new DOMParser().parseFromString(text, "text/html");
      const body = page.querySelector("main");
      const main = document.querySelector("main");
      if (!body || !main || busy || queue.length > 0 || ticked()) return;
      main.replaceChildren(...body.childNodes);
      // A decided row the server still shows was not decided after all (it changed meanwhile): show it.
      // The rest stay remembered, so an older copy from the worker cannot bring them back.
      for (const row of main.querySelectorAll("[data-key]")) done.delete(row.getAttribute("data-key"));
      recount();
    } catch {}
  }
  async function pump() {
    if (busy) return;
    const job = queue.shift();
    if (!job) {
      clearTimeout(idle);
      // Settle on the server's view once the user pauses: rows that moved (an approved agent task) show up there.
      idle = setTimeout(settle, 1200);
      setTimeout(() => { if (!busy && queue.length === 0 && toast && !toast.classList.contains("error")) say(""); }, 1500);
      return;
    }
    busy = true;
    status();
    let failure = null;
    try {
      const response = await fetch(job.action, { method: "POST", body: job.body, credentials: "same-origin", headers: { accept: "application/json" } });
      if (response.status === 401) failure = "signed-out";
      else if (!response.ok) failure = "failed";
    } catch {
      failure = "failed";
    }
    busy = false;
    if (failure) {
      // Nothing after a failure is sent: bring every row back and let the user press again.
      const back = new Set(job.keys);
      for (const rest of queue.splice(0)) for (const key of rest.keys) back.add(key);
      for (const key of back) done.delete(key);
      show(back);
      if (failure === "signed-out") say("サインインが切れたため保存できませんでした。", true, { href: "/login?next=" + encodeURIComponent(location.pathname), text: "サインインし直す" });
      else say("保存できませんでした。もう一度押してください。", true);
      return;
    }
    // The item may now be back in the other list (an approval cancelled): only this side stays decided.
    for (const key of job.keys) {
      const [side, ...rest] = key.split(":");
      const other = side === "open" ? "accepted" : side === "accepted" ? "open" : null;
      if (other) done.delete(other + ":" + rest.join(":"));
    }
    status();
    pump();
  }
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.hasAttribute("data-async") || !window.fetch) return;
    event.preventDefault();
    const submitter = event.submitter;
    const own = submitter && submitter.closest("[data-key]");
    const rows = own ? [own] : [...form.querySelectorAll("input[type=checkbox]:checked")].map((box) => box.closest("[data-key]")).filter(Boolean);
    if (rows.length === 0) {
      say("先にチェックを付けてください");
      setTimeout(() => say(""), 2000);
      return;
    }
    const body = new FormData(form);
    // Only the pressed row: the ticked boxes belong to a bulk decision.
    if (own) body.delete("item");
    if (submitter && submitter.name) body.set(submitter.name, submitter.value);
    const keys = rows.map((row) => row.getAttribute("data-key"));
    for (const key of keys) done.add(key);
    for (const row of rows) for (const box of row.querySelectorAll("input[type=checkbox]")) box.checked = false;
    hide(new Set(keys));
    clearTimeout(idle);
    queue.push({ action: form.action, body, keys });
    status();
    pump();
  });
  // A page from the worker (opened again, back to the front): it may predate the last post, so keep decided rows hidden.
  document.addEventListener("pwa:updated", () => hide(done));
})();

if ("serviceWorker" in navigator) {
  const here = () => location.href.split("#")[0];
  // The first visit is not served by the worker yet: ask it to keep this page, so the next open is instant.
  const first = !navigator.serviceWorker.controller;
  navigator.serviceWorker.register(${JSON.stringify(SW_PATH)}, { scope: "/" }).catch(() => {});
  if (first) navigator.serviceWorker.ready.then((r) => r.active && r.active.postMessage({ type: "refresh", url: here() })).catch(() => {});
  navigator.serviceWorker.addEventListener("message", async (event) => {
    const data = event.data || {};
    const main = document.querySelector("main");
    if (!main) return;
    if (data.type === "updated" && data.url === here()) {
      // Not while rows are ticked for a bulk decision: the swap would clear the ticks.
      if (document.querySelector("form[data-async] input[type=checkbox]:checked")) return;
      const response = await caches.match(data.url);
      if (!response) return;
      const fresh = new DOMParser().parseFromString(await response.text(), "text/html");
      const body = fresh.querySelector("main");
      if (!body) return;
      main.replaceChildren(...body.childNodes);
      document.title = fresh.title;
      document.dispatchEvent(new Event("pwa:updated"));
    } else if (data.type === "signed-out" && !document.getElementById("signed-out")) {
      const note = document.createElement("p");
      note.id = "signed-out";
      note.className = "notice";
      note.setAttribute("role", "status");
      note.append("サインインが切れたため、前に開いたときの内容を表示しています。");
      const link = document.createElement("a");
      link.href = "/login?next=" + encodeURIComponent(location.pathname);
      link.textContent = "サインインし直す";
      note.append(" ", link);
      main.prepend(note);
    }
  });
  document.addEventListener("visibilitychange", () => {
    const worker = navigator.serviceWorker.controller;
    if (document.visibilityState === "visible" && worker) worker.postMessage({ type: "refresh", url: here() });
  });
}
`;

const ICONS: Record<string, string> = {
  "180": "iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAIAAACyr5FlAAABdUlEQVR42u3dUQ2AIBRAUXFEwSLYA7MZxCSWsYB/8PFg5wRgyO7eF5NUatvgz+4IEAfiQByIA3EgDsSBOBAH4gBxIA7EgTgQB+JAHIgDcSAOEAfiQByIA3EgDsSBOBAH4gBxIA7EgTgQB+JAHIgDcSAOxAHiQByIA3EgDmLJoXbzPnf/Isd52b/JgTgQB+JAHIgDcSAOEAfiQByIA3EgDsSBOBAH4gBxIA7EgTgQB+JAHIgDcSAOxAHiQByMkdf7pCE/ycDkQByIA3EgDsSBOBAH4kAciAPEgTgQB+JAHIgDcSAOVrbgHdLZ33gzORAH4kAciAPEgTgQB+JAHIgDcSAOxIE4EAeIA3EgDsSBOBAH4kAciANxgDgQB+JAHIgDcTCDVGpzCpgciANxIA7EgTgQB+JAHIgDxIE4EAfiQByIA3EgDsSBOEAciANxIA7EgTgQB+JAHIgDcYA4EAfiQByIA3EgDsSBOBAHiANxIA7EgTgI5APu6g4u3/O4jQAAAABJRU5ErkJggg==",
  "192": "iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAIAAADdvvtQAAABkElEQVR42u3dsQ2AIBBAUTGMgovAHjCbgziJy9haGkNBLu8NYIT8HBWaSu0b/LXbAgSEgBAQAgIBISAEhIBAQAgIASEgEBACQkAICASEgBAQAkJAICAEhIAQEAgIASEgBAQCQkAICAGBgBAQAkJACAgEhIAQEAICASEgBISAQEAICAERUF7wne7rnPWoow3LMYFwhCEgEBACQkAICASEgBAQAkJAICAEhIAQEAgIASEgBAQCQkAICAGBgBAQAkJACAgEhIAQEAKC73Ls5U38OhgmEAJCQAgIBISAEBACQkAgIASEgBAQCAgBISAEBAJCQAgIAcFb8FsZwf4bbwIhIBAQAkJACAgBgYAQEAJCQCAgBISAEBAICAEhIAQEAkJACAgBgYAQEAJCQAgIBISAEBACAgEhIJaWSu12ARMIASEgBAQCQkAICAGBgBAQAkJAICAEhIAQEAgIASEgBISAQEAICAEhIBAQAkJACAgEhIAQEAICASEgBISAEBAICAEhIAQEAkJACAgBgYAQEAIimgef4A5G5Qs/KwAAAABJRU5ErkJggg==",
  "512": "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAIAAAB7GkOtAAAFyklEQVR42u3XDQ2AIBRGUXFEwSLSA7IRhCSUMYTo/DmngZ9sdy+kvSwA/M9qAgABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAAzokmeI7R29s/YcvVf/ROvBMXAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAgAAAIAAACAAAAgCAAADwEdEETDR6MwK4AAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAAZogmYKItVyNcbfRmBFwAAAgAAAIAgAAAIAAACAAAAgAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAMAdQtqLFQBcAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAIgAkABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAIATDrA7EMaaMNmZAAAAAElFTkSuQmCC",
};

export function swJs(): Response {
  // The browser checks for a new worker on navigation; no-cache keeps that check honest.
  return new Response(SW_JS, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" } });
}

export function pwaJs(): Response {
  return new Response(PWA_JS, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=300" } });
}

export function icon(size: string): Response {
  const data = ICONS[size];
  if (!data) return new Response("not found", { status: 404 });
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
}

// Opens on the app where the deployment has it, otherwise on the first feature page there is (the topic index's
// "now"), otherwise on the home page. `id` keeps an installed copy the same app when the start changes.
export function manifest(env: Env): Response {
  const first = features(env).find((f) => f.userPage);
  const body = {
    name: `Heddleway · ${organizationName(env)}`,
    short_name: "Heddleway",
    lang: "ja",
    id: first ? `/features/${first.name}` : "/",
    start_url: hasApp(env) ? "/" : first ? `/features/${first.name}` : "/",
    scope: "/",
    display: "standalone",
    background_color: "#e9edf0",
    theme_color: "#24425e",
    icons: [
      { src: "/assets/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/assets/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/assets/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=300" } });
}
