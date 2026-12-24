import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Agent, AllowedApp, Connection, Connections, LocalServices } from "@/features/settings/api";
import { makeRouter } from "@/router";

const ME = { user: { id: "user-1", name: "山田 花子" }, organization: "Acme", admin: false, tunnel: true, features: [] };
const AT = Date.UTC(2026, 10, 20);

const connection = (over: Partial<Connection>): Connection => ({ id: "c-1", service: "mail", name: "メール", account: "hanako@example.com", signIn: true, createdAt: AT, usedAt: AT, broken: false, extra: false, ...over });

let connections: Connections;
let apps: AllowedApp[];
let local: LocalServices;
let agent: Agent;
let refuse: Response | null;
let posts: [string, unknown][];

beforeEach(() => {
  connections = {
    connections: [connection({}), connection({ id: "c-2", service: "docs", name: "文書", account: "", broken: true }), connection({ id: "c-3", service: "board", name: "案件", account: "", signIn: false, usedAt: null })],
    builtin: [{ service: "index", name: "索引" }],
    available: [
      { service: "mail", name: "メール", provider: "A 社", signIn: true, fields: [] },
      { service: "calendar", name: "予定表", provider: "A 社", signIn: true, fields: [] },
      { service: "search", name: "検索", provider: "その他", signIn: false, fields: [{ name: "x-api-key", label: "API キー", secret: true }] },
    ],
    features: [{ name: "index", displayName: "トピック索引", about: "接続を読み取ります。", enabled: true }],
  };
  apps = [{ id: "g1", name: "エージェント", host: "agent.example", createdAt: AT }];
  local = { pairing: true, callable: [{ service: "mail", name: "メール" }], services: [{ id: "s-1", name: "dev-pc", strict: false, createdAt: AT, connected: false, connectedAt: AT, disconnectedAt: AT, version: "1.2.0", callback: ["old"] }] };
  agent = {
    url: "https://gw.example/mcp", host: "gw.example", name: "Acme Gateway", command: "claude mcp add --transport http acme https://gw.example/mcp", marketplace: ["/plugin install heddleway@heddleway"],
    plugins: [{ name: "heddleway", version: "1.0.0", description: "共通の手順", dependencies: [], uploaded: false }], skills: { uploaded: false, builtin: null },
  };
  refuse = null;
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push([path.replace("/ui/api/settings/", ""), JSON.parse(init.body as string)]);
      return refuse ?? Response.json(path.endsWith("/start") ? { location: "https://login.example/authorize" } : { ok: true });
    }
    const name = path.split("/").pop()!;
    return Response.json({ connections, grants: { apps }, "local-services": local, agent }[name] ?? ME);
  }));
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("scrollTo", () => {});
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function open(path = "/app/connections") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findAllByText("接続サービス");
  return router;
}
const press = async (name: string | RegExp, within_: { getByRole: typeof screen.getByRole } = screen) => userEvent.click(within_.getByRole("button", { name }));
/** The app's other status is the empty notice of the topic index's operations. */
const said = (text: string) => waitFor(() => expect(screen.getAllByRole("status").map((e) => e.textContent).join("")).toContain(text));
const services = () => screen.getByRole("table", { name: "接続サービス" });

describe("The services", () => {
  it("shows the account, the state and the last use, and finds one by any of them", async () => {
    await open();
    const rows = within(services()).getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(rows[0]).toContain("hanako@example.com");
    expect(rows[0]).toContain("接続済み");
    expect(rows[0]).toContain("11/20");
    expect(rows[1]).toContain("要再接続");
    expect(rows[2]).toContain("API キー");
    expect(rows[3]).toContain("索引");
    await userEvent.type(screen.getByRole("searchbox", { name: "サービスを検索" }), "HANAKO");
    expect(within(services()).getAllByRole("row")).toHaveLength(2);
  });

  it("reconnects a broken one at its service", async () => {
    await open();
    await press("文書: 再接続");
    await waitFor(() => expect(posts).toEqual([["connections/start", { service: "docs", credential: "c-2" }]]));
  });

  it("asks before deleting, by name, and says so afterwards", async () => {
    await open();
    await press("メール (hanako@example.com): 詳細");
    await press("削除", within(await screen.findByRole("dialog")));
    const question = within(await screen.findByRole("alertdialog", { name: "メール の接続を削除" }));
    expect(posts).toEqual([]);
    connections = { ...connections, connections: connections.connections.slice(1) };
    await press("削除", question);
    await said("メール の接続を削除しました。");
    expect(posts).toEqual([["connections/c-1/delete", {}]]);
    await waitFor(() => expect(within(services()).queryByText("メール")).toBeNull());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("keeps the question open when it did not work", async () => {
    await open();
    await press("メール (hanako@example.com): 詳細");
    await press("削除", within(await screen.findByRole("dialog")));
    refuse = new Response("down", { status: 503 });
    const question = within(await screen.findByRole("alertdialog"));
    await press("削除", question);
    expect((await question.findByRole("alert")).textContent).toContain("実行できませんでした");
    await press("キャンセル", question);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("offers no reconnecting for a key, and points out a second connection", async () => {
    connections.connections[2]!.extra = true;
    await open();
    await press("案件: 詳細");
    const box = within(await screen.findByRole("dialog", { name: "案件" }));
    expect(box.queryByRole("button", { name: "再接続" })).toBeNull();
    expect(box.getByText(/使用しない接続を削除/)).toBeTruthy();
  });
});

describe("Adding a service", () => {
  it("chooses one, and signs in at it", async () => {
    const router = await open();
    await press("追加");
    const box = within(await screen.findByRole("dialog", { name: "サービスの追加" }));
    expect(box.getByRole<HTMLButtonElement>("button", { name: /メール/ }).disabled).toBe(true);
    await press("予定表", box);
    expect(router.state.location.search).toEqual({ add: "calendar" });
    await press("サインイン", within(await screen.findByRole("dialog", { name: "予定表 の接続" })));
    await waitFor(() => expect(posts).toEqual([["connections/start", { service: "calendar" }]]));
  });

  it("takes a key, says in the Worker's words why it was refused, and closes when it worked", async () => {
    const router = await open("/app/connections?add=search");
    const box = within(await screen.findByRole("dialog", { name: "検索 の接続" }));
    const input = box.getByLabelText<HTMLInputElement>("API キー");
    expect(input.type).toBe("password");
    await userEvent.type(input, "secret");
    refuse = Response.json({ error: "refused", message: "サインインできませんでした。" }, { status: 400 });
    await press("接続", box);
    expect((await box.findByRole("alert")).textContent).toBe("サインインできませんでした。");
    refuse = null;
    await press("接続", box);
    await said("検索 を接続しました。");
    expect(posts.at(-1)).toEqual(["connections", { service: "search", values: { "x-api-key": "secret" } }]);
    expect(router.state.location.search).toEqual({});
  });

  it("says when the service in the address is unknown or connected", async () => {
    await open("/app/connections?add=nothing");
    expect(await screen.findByText(/追加できるサービスにありません/)).toBeTruthy();
    cleanup();
    await open("/app/connections?add=mail");
    expect(await screen.findByText(/接続済みです/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "サインイン" })).toBeNull();
  });
});

describe("Coming back from a service", () => {
  it("says what happened, until it is closed", async () => {
    const router = await open("/app/connections?added=mail");
    await said("メール を接続しました。");
    await press("閉じる");
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    cleanup();
    await open("/app/connections?error=denied&service=calendar");
    expect(screen.getByRole("alert").textContent).toContain("予定表 で許可されなかった");
  });
});

describe("What may use the connections", () => {
  it("revokes an app and turns a feature off, each after asking", async () => {
    await open();
    await userEvent.click(await screen.findByRole("button", { name: /^エージェント .*取り消し$/ }));
    await press("許可を取り消し", within(await screen.findByRole("alertdialog", { name: "エージェント の許可を取り消し" })));
    await waitFor(() => expect(posts).toEqual([["grants/g1/revoke", {}]]));
    await press("トピック索引: 設定");
    await press("無効化", within(await screen.findByRole("dialog", { name: "トピック索引" })));
    await press("無効化", within(await screen.findByRole("alertdialog", { name: "トピック索引を無効化" })));
    await waitFor(() => expect(posts.at(-1)).toEqual(["consents/index/disable", {}]));
  });

  it("starts with the agent when no app is allowed yet", async () => {
    apps = [];
    await open();
    expect(await screen.findByText("エージェントが未接続です")).toBeTruthy();
    expect(await screen.findByText("https://gw.example/mcp")).toBeTruthy();
  });

  it("sets what a local service may call, with a gone one still there to take out", async () => {
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "dev-pc: 設定" }));
    const box = within(await screen.findByRole("dialog", { name: "dev-pc" }));
    await userEvent.click(box.getByRole("checkbox", { name: "メール" }));
    await userEvent.click(box.getByRole("checkbox", { name: "old" }));
    await press("保存", box);
    await waitFor(() => expect(posts).toEqual([["local-services/s-1", { callback: ["mail"] }]]));
    await said("dev-pc の設定を保存しました。");
  });

  it("gives the setup steps and the plugins", async () => {
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "プラグイン" }));
    const box = within(await screen.findByRole("dialog", { name: "プラグイン" }));
    expect(box.getByRole("link", { name: "heddleway をダウンロード" }).getAttribute("href")).toBe("/plugins/heddleway.zip");
    expect(box.queryByText(/共通スキルの配信/)).toBeNull();
  });
});
