import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "@/lib/api";
import { makeRouter } from "@/router";

const ME: Me = {
  user: { id: "user-1", name: "山田 花子" },
  organization: "Acme",
  admin: false,
  tunnel: true,
  features: [{ name: "topic-index", displayName: "トピック索引", enabled: true, home: true }],
};

const LISTS = { userId: "user-1", name: "山田 花子", lists: [], guides: [{ title: "Gmail", text: "", ask: "トピック索引に Gmail を接続して" }] };
const SETTINGS: Record<string, unknown> = {
  connections: { connections: [], builtin: [], available: [], features: [] },
  grants: { apps: [] },
  "local-services": { pairing: false, callable: null, services: [] },
  agent: { url: "https://gw.example/mcp", host: "gw.example", name: "Acme Gateway", command: "claude mcp add", marketplace: [], plugins: [], skills: { uploaded: false, builtin: null } },
};
const NOW = { at: "2026-12-24T00:00:00Z", lists: [], suggestions: 0, sections: { mine: [], attention: [], awaiting: [], triage: [] } };

let answer: () => Response;
function open(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
const menu = () => within(screen.getByRole("navigation", { name: "メイン" }));
const links = () => menu().getAllByRole("link").map((a) => a.getAttribute("aria-label"));

beforeEach(() => {
  answer = () => Response.json(ME);
  vi.stubGlobal("fetch", vi.fn(async (path: string) => (path.includes("/settings/") ? Response.json(SETTINGS[path.split("/").pop()!]) : path.endsWith("/topic-index/now") ? Response.json(NOW) : path.endsWith("/topic-index/lists") ? Response.json(LISTS) : answer())));
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("scrollTo", () => {});
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("Where /app leads", () => {
  it("to 今やること for a member of a list", async () => {
    open("/app");
    expect(await screen.findByRole("heading", { name: "今やること" })).toBeTruthy();
    expect(document.title).toBe("今やること · Acme");
  });

  it("to 接続・連携 for everyone else", async () => {
    answer = () => Response.json({ ...ME, features: [{ ...ME.features[0], home: false }] });
    open("/app");
    expect(await screen.findByRole("heading", { name: "接続・連携" })).toBeTruthy();
  });
});

describe("The menu", () => {
  it("offers a member the work and settings screens, and marks the current one", async () => {
    open("/app/lists");
    await screen.findByRole("heading", { name: "リスト" });
    expect(links()).toEqual(["今やること", "提案", "リスト", "接続・連携"]);
    expect(menu().getByRole("link", { name: "リスト" }).getAttribute("aria-current")).toBe("page");
    expect(menu().getByRole("link", { name: "提案" }).getAttribute("href")).toBe("/app/suggestions");
  });

  it("adds the admin screens for an admin, and drops the topic index's where the deployment has none", async () => {
    answer = () => Response.json({ ...ME, admin: true, features: [] });
    open("/app");
    await screen.findByRole("heading", { name: "接続・連携" });
    expect(links()).toEqual(["接続・連携", "サービス管理", "アプリ管理", "ローカルサービス管理", "プラグイン管理"]);
  });

  it("leaves out the local services where the deployment takes no tunnel connections", async () => {
    answer = () => Response.json({ ...ME, admin: true, tunnel: false });
    open("/app/now");
    await screen.findByRole("heading", { name: "今やること" });
    expect(links()).toContain("サービス管理");
    expect(links()).not.toContain("ローカルサービス管理");
  });

  it("opens to show the names, and stays open the next time", async () => {
    open("/app/now");
    await screen.findByRole("heading", { name: "今やること" });
    const toggle = menu().getByRole("button", { name: "メニュー名の表示" });
    expect(menu().queryByText("リスト")).toBeNull();
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(menu().getByText("リスト")).toBeTruthy();
    cleanup();
    open("/app/now");
    await screen.findByRole("heading", { name: "今やること" });
    expect(menu().getByText("リスト")).toBeTruthy();
  });

  it("signs out by posting the form", async () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, "requestSubmit").mockImplementation(() => {});
    open("/app/now");
    await screen.findByRole("heading", { name: "今やること" });
    await userEvent.click(menu().getByRole("button", { name: "アカウント" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "サインアウト" }));
    await vi.waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.contexts[0]).toMatchObject({ method: "post" });
    expect((submit.mock.contexts[0] as HTMLFormElement).getAttribute("action")).toBe("/logout");
  });
});

describe("A screen", () => {
  it("that is not built yet links to the page that does the job now", async () => {
    answer = () => Response.json({ ...ME, admin: true });
    open("/app/admin/services");
    expect((await screen.findByRole("link", { name: "現在の画面を開く" })).getAttribute("href")).toBe("/admin/services");
  });

  it("that is not the user's, or does not exist, is not found", async () => {
    for (const path of ["/app/admin/services", "/app/nothing"]) {
      open(path);
      expect(await screen.findByText("ページが見つかりません。"), path).toBeTruthy();
      cleanup();
    }
  });
});

describe("When the user's information cannot be read", () => {
  it("offers the sign-in, back to the same place, once the session is gone", async () => {
    answer = () => Response.json({ error: "signed_out" }, { status: 401 });
    for (const path of ["/app", "/app/connections?q=a"]) {
      open(path);
      const link = await screen.findByRole("link", { name: "サインイン" });
      expect(decodeURIComponent(link.getAttribute("href")!.replace("/login?next=", "")).replace(/\/(?=\?|$)/, "")).toBe(path);
      cleanup();
    }
  });

  it("offers to load again after another failure", async () => {
    answer = () => new Response("down", { status: 503 });
    open("/app/now");
    const again = await screen.findByRole("button", { name: "再読み込み" });
    answer = () => Response.json(ME);
    await userEvent.click(again);
    expect(await screen.findByRole("heading", { name: "今やること" })).toBeTruthy();
  });
});
