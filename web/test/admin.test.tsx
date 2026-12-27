import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppPreview, Service, Services } from "@/features/admin/api";
import { makeRouter } from "@/router";

const ME = { user: { id: "user-1", name: "山田 花子" }, organization: "Acme", admin: true, tunnel: true, features: [] };
const AT = Date.UTC(2026, 10, 20);

const service = (over: Partial<Service>): Service => ({ service: "mail", name: "メール", provider: "A 社", baseUrl: "https://mail.example", auth: "oauth2", source: "catalog", ready: true, client: "a-login", entered: null, ...over });

let services: Services;
let preview: AppPreview;
let refuse: string;
let wide: boolean;
let posts: [string, unknown][];
const PORT = { service: "mail", serviceName: "メール", method: "GET", path: "^/messages$" };
const APP = { name: "watch", displayName: "見張り", clientId: "https://app.example/client.json", description: "決まったリストを確認します", ports: [PORT] };

beforeEach(() => {
  services = {
    callbackUrl: "https://gw.example/connect/callback",
    services: [
      service({}),
      service({ service: "calendar", name: "予定表", ready: false, client: "b-login" }),
      service({ service: "stock", name: "在庫", auth: "headers", source: "admin", client: null, entered: { config: { display_name: "在庫", base_url: "https://stock.example", auth: { type: "headers", headers: [{ name: "x-api-key", label: "API キー" }] } }, clientId: "" } }),
      service({ service: "internal", name: "社内", auth: "identity", source: "config", client: null }),
    ],
    clients: [
      { name: "a-login", services: ["mail"], state: "secret", id: "" },
      { name: "b-login", services: ["calendar"], state: "unset", id: "" },
    ],
  };
  preview = { definition: { ...APP, ports: [PORT, { ...PORT, method: "POST", path: "^/notes$" }] }, existing: { ...APP, ports: [PORT, { ...PORT, path: "^/old$" }] }, conflict: false, examples: [{ example: "GET mail /messages", expected: true, actual: true }], approval: "signed" };
  refuse = "";
  wide = true;
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const name = path.replace("/ui/api/admin/", "");
    if (init?.method === "POST") {
      posts.push([name, JSON.parse(init.body as string)]);
      if (refuse) return Response.json({ error: "refused", message: refuse }, { status: 400 });
      return Response.json(name === "app-preview" ? preview : name === "apps" ? { name: "見張り" } : name === "plugins" ? { name: "skills" } : { ok: true });
    }
    const answers: Record<string, unknown> = {
      services,
      apps: { apps: [{ ...APP, approvedAt: AT }] },
      plugins: { plugins: [{ name: "heddleway", version: "1.0.0", description: "共通", dependencies: [], uploaded: null }, { name: "own", version: "2.0.0", description: "自社", dependencies: [], uploaded: { at: AT, size: 2048 } }] },
      "local-services": { pairing: false, callback: true, services: [{ id: "s-1", name: "dev-pc", owner: "佐藤 太郎", createdAt: AT, connected: true, connectedAt: AT, disconnectedAt: null }] },
    };
    return Response.json(answers[name] ?? ME);
  }));
  vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("scrollTo", () => {});
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function open(path: string, heading: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={makeRouter(queryClient, createMemoryHistory({ initialEntries: [`/app/admin/${path}`] }))} />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: heading });
  await waitFor(() => expect(screen.queryByText("読み込んでいます…")).toBeNull());
}
type Scope = { getByRole: typeof screen.getByRole };
const press = async (name: string | RegExp, scope: Scope = screen) => userEvent.click(scope.getByRole("button", { name }));
const said = (text: string) => waitFor(() => expect(screen.getAllByRole("status").map((e) => e.textContent).join("")).toContain(text));
const panel = (name: string) => within(screen.getByRole("complementary", { name }));
const names = () => within(screen.getByRole("table")).getAllByRole("rowheader").map((r) => within(r).getByRole("button").textContent);

describe("サービス管理", () => {
  it("narrows by text, source and state", async () => {
    await open("services", "サービス管理");
    expect(names()).toEqual(["メール", "予定表", "在庫", "社内"]);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "状態" }), "OAuth 設定が未完了");
    expect(names()).toEqual(["予定表"]);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "状態" }), "すべての状態");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "登録元" }), "画面");
    expect(names()).toEqual(["在庫"]);
    await userEvent.type(screen.getByRole("searchbox"), "mail");
    expect(screen.getByText("該当するサービスはありません。")).toBeTruthy();
  });

  it("adds one with a key, and shows why it was refused", async () => {
    await open("services", "サービス管理");
    await press("追加");
    const form = panel("サービスの追加");
    await userEvent.type(form.getByLabelText("名称"), "倉庫");
    await userEvent.type(form.getByLabelText("識別子"), "depot");
    await userEvent.type(form.getByLabelText("ベース URL"), "https://depot.example");
    await userEvent.type(form.getByLabelText("ヘッダー名 1"), "x-key");
    await userEvent.type(form.getByLabelText("接頭辞 1"), "Bearer ");
    refuse = "「depot」は登録済みです。";
    await press("追加", form);
    expect((await form.findByRole("alert")).textContent).toBe(refuse);
    refuse = "";
    await press("追加", form);
    await said("倉庫 を追加しました。");
    expect(posts.at(-1)).toEqual(["services", { service: "depot", config: { display_name: "倉庫", provider: "", base_url: "https://depot.example", auth: { type: "headers", headers: [{ name: "x-key", label: "", prefix: "Bearer " }] } }, clientId: "", clientSecret: "" }]);
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("changes one to OAuth 2.0", async () => {
    await open("services", "サービス管理");
    await press("在庫");
    const form = panel("在庫");
    await userEvent.selectOptions(form.getByRole("combobox"), "OAuth 2.0");
    await userEvent.type(form.getByLabelText("認可 URL"), "https://login.example/a");
    await userEvent.type(form.getByLabelText("トークン URL"), "https://login.example/t");
    await userEvent.type(form.getByLabelText("認可の追加パラメータ"), "prompt");
    await userEvent.type(form.getByLabelText("クライアント ID"), "cid");
    await userEvent.type(form.getByLabelText("クライアントシークレット"), "hush");
    await press("保存", form);
    expect(posts).toEqual([]);
    await userEvent.type(form.getByLabelText("認可の追加パラメータ"), "=a=b");
    await press("保存", form);
    await said("在庫 を保存しました。");
    expect(posts).toEqual([["services/stock", { config: { display_name: "在庫", provider: "", base_url: "https://stock.example", auth: { type: "oauth2", authorization_url: "https://login.example/a", token_url: "https://login.example/t", scope: "", authorize_params: { prompt: "a=b" }, client_auth: "post" } }, clientId: "cid", clientSecret: "hush" }]]);
  });

  it("deletes one after asking", async () => {
    await open("services", "サービス管理");
    await press("在庫");
    await press("削除", panel("在庫"));
    expect(posts).toEqual([]);
    await press("削除", within(await screen.findByRole("alertdialog", { name: "在庫 を削除" })));
    await said("在庫 を削除しました。");
    expect(posts).toEqual([["services/stock/delete", {}]]);
  });

  it("sets the OAuth client of a built-in one, unless the deployment's secret does", async () => {
    await open("services", "サービス管理");
    await press("予定表");
    const form = panel("予定表");
    await userEvent.type(form.getByLabelText("クライアント ID"), "cid");
    await userEvent.type(form.getByLabelText("クライアントシークレット"), "hush");
    await press("保存", form);
    await said("b-login の OAuth クライアントを保存しました。");
    expect(posts).toEqual([["clients/b-login", { clientId: "cid", clientSecret: "hush" }]]);
    await press("メール");
    expect(panel("メール").getByText(/OAUTH_A_LOGIN_CLIENT_ID/)).toBeTruthy();
    expect(panel("メール").queryByRole("button", { name: "保存" })).toBeNull();
  });

  it("opens a box in place of the side panel on a phone", async () => {
    wide = false;
    await open("services", "サービス管理");
    await press("社内");
    expect(within(await screen.findByRole("dialog", { name: "社内" })).getByText(/設定ファイルを編集してデプロイ/)).toBeTruthy();
    expect(screen.queryByRole("complementary")).toBeNull();
  });
});

describe("アプリ管理", () => {
  it("shows what a new definition changes before approving it", async () => {
    await open("apps", "アプリ管理");
    await press("見張り");
    await press("最新の定義を確認", within(await screen.findByRole("dialog", { name: "見張り" })));
    const box = within(screen.getByRole("dialog", { name: "見張り" }));
    await waitFor(() => box.getByRole("button", { name: "承認" }));
    const ports = box.getAllByRole("listitem").map((l) => l.textContent);
    expect(ports.slice(0, 3)).toEqual(["メールGET ^/messages$", "追加メールPOST ^/notes$", "除外メールGET ^/old$"]);
    await press("承認", box);
    await said("見張り の定義を承認しました。");
    expect(posts).toEqual([["app-preview", { clientId: APP.clientId }], ["apps", { approval: "signed" }]]);
  });

  it("cannot approve one whose examples fail", async () => {
    preview = { ...preview, existing: null, examples: [{ example: "POST mail /send", expected: false, actual: true }], approval: null };
    await open("apps", "アプリ管理");
    await press("登録");
    const box = within(await screen.findByRole("dialog", { name: "アプリの登録" }));
    await userEvent.type(box.getByLabelText("クライアント ID"), APP.clientId);
    await press("読み込む", box);
    expect((await box.findByRole("alert")).textContent).toContain("承認できません");
    expect(box.queryByRole("button", { name: "承認" })).toBeNull();
  });
});

describe("プラグイン管理", () => {
  it("adds a zip, and deletes only an added one", async () => {
    await open("plugins", "プラグイン管理");
    await press("追加");
    const box = within(await screen.findByRole("dialog", { name: "プラグインの追加" }));
    await userEvent.upload(box.getByLabelText("zip ファイル"), new File(["zip"], "a.zip", { type: "application/zip" }));
    await press("追加", box);
    await said("skills を追加しました。");
    expect(posts).toEqual([["plugins", { zip: btoa("zip") }]]);
    await press("heddleway");
    expect(within(await screen.findByRole("dialog", { name: "heddleway" })).queryByRole("button", { name: "削除" })).toBeNull();
    await press("閉じる", within(screen.getByRole("dialog", { name: "heddleway" })));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await press("own");
    await press("削除", within(await screen.findByRole("dialog", { name: "own" })));
    await press("削除", within(await screen.findByRole("alertdialog", { name: "own を削除" })));
    await said("own を削除しました。");
  });
});

describe("ローカルサービス管理", () => {
  it("names the owner, and deletes after asking", async () => {
    await open("local-services", "ローカルサービス管理");
    expect(screen.getByText("停止中")).toBeTruthy();
    await press("dev-pc (佐藤 太郎): 削除");
    await press("削除", within(await screen.findByRole("alertdialog", { name: "dev-pc を削除" })));
    await said("dev-pc を削除しました。");
    expect(posts).toEqual([["local-services/s-1/delete", {}]]);
  });
});
