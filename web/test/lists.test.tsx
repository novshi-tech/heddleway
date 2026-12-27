import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Done, ListInfo, OpenSection, TeamRow, Topics } from "@/features/topic-index/api";
import { makeRouter } from "@/router";

const row = (id: string, title: string, more: Partial<TeamRow> = {}): TeamRow => ({ id, title, listId: "l1", at: "2026-12-24T00:00:00Z", due: null, assignees: [], counterparts: ["佐藤 太郎"], dismissible: true, claimable: true, done: null, ...more });
const list = (id: string, name: string, more: Partial<ListInfo> = {}): ListInfo => ({ id, name, kind: "teams", kindName: "Teams のチャネル", shared: true, open: 3, members: [{ id: "user-1", name: "山田 花子" }, { id: "user-2", name: "鈴木 一郎" }], sync: { status: "ok", reason: null, at: "2026-12-24T00:00:00Z" }, ...more });

let sections: Record<OpenSection, TeamRow[]>;
let total: Partial<Record<OpenSection, number>>;
let done: Record<string, Done>;
let lists: ListInfo[];
let asked: URL[];
let posts: { path: string; body: unknown }[];
let wide: boolean;

function answer(input: string, init?: RequestInit): Response {
  const url = new URL(input, "https://gw.example");
  const path = url.pathname.replace("/ui/api", "").replace("/features/topic-index", "");
  if (init?.method === "POST") {
    posts.push({ path, body: JSON.parse(String(init.body)) });
    const id = path.split("/")[2];
    const { op } = posts.at(-1)!.body as { op: string };
    const from = [...Object.values(sections), done[""]!.rows].find((rows) => rows.some((r) => r.id === id))!;
    const [moved] = from.splice(from.findIndex((r) => r.id === id), 1);
    (op === "dismiss" ? done[""]!.rows : op === "claim" ? sections.active : sections.triage).unshift({ ...moved!, done: op === "dismiss" ? "here" : null });
    return Response.json({ changed: true });
  }
  asked.push(url);
  if (path === "/me") return Response.json({ user: { id: "user-1", name: "山田 花子" }, organization: "Acme", admin: false, tunnel: true, features: [{ name: "topic-index", displayName: "トピック索引", enabled: true, home: true }] });
  if (path === "/lists") return Response.json({ userId: "user-1", name: "山田 花子", lists, guides: [{ title: "Gmail", text: "", ask: "トピック索引に Gmail を接続して" }] });
  if (path === "/topics/done") return Response.json(done[url.searchParams.get("before")!] ?? { rows: [], next: null });
  if (path === "/topics") {
    const q = url.searchParams.get("q")!;
    const of = (name: OpenSection) => {
      const rows = sections[name].filter((r) => r.title.includes(q) && [r.listId, ""].includes(url.searchParams.get("list")!));
      return { total: total[name] ?? rows.length, rows };
    };
    return Response.json({ at: "2026-12-24T00:00:00Z", sections: { triage: of("triage"), active: of("active"), awaiting: of("awaiting") } } satisfies Topics);
  }
  const id = path.split("/")[2]!;
  const r = [...Object.values(sections).flat(), ...Object.values(done).flatMap((d) => d.rows)].find((x) => x.id === id);
  return Response.json({ id, title: r?.title, list: { id: "l1", name: "営業", kind: null, shared: true }, assignees: r?.assignees ?? [], triage: false, counterparts: [], status: null, due: null, done: r?.done ?? null, actions: r?.done ? ["reopen"] : ["claim", "dismiss"], source: null, agentUrl: null, suggestions: [], linked: [], entries: [] });
}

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
const table = () => within(screen.getByRole("region", { name: "トピック一覧" }));
const inSection = (name: string) => within(table().getByRole("region", { name })).queryAllByRole("listitem").map((li) => li.querySelector("button")!.title);
const nav = () => within(screen.getByRole("navigation", { name: "リスト" }));

beforeEach(() => {
  sections = { triage: [row("t1", "雨漏りの連絡"), row("t2", "課題の起票", { claimable: false, dismissible: false })], active: [row("t3", "契約更新", { assignees: ["鈴木 一郎"], listId: "l2" })], awaiting: [row("t4", "見積の返事", { assignees: ["山田 花子"] })] };
  total = {};
  done = { "": { rows: [row("t5", "請求書の再送", { done: "here", dismissible: false, claimable: false })], next: { before: "2026-12-17T00:00:00Z|~", at: "2026-12-17T00:00:00Z" } }, "2026-12-17T00:00:00Z|~": { rows: [row("t6", "古い相談", { done: "source" })], next: null } };
  lists = [list("l1", "営業"), list("l2", "開発", { open: 1, sync: { status: "broken", reason: "権限がありません", at: null } }), list("l3", "Gmail", { shared: false, open: 0, members: [] })];
  asked = [];
  posts = [];
  wide = true;
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => answer(input, init)));
  vi.stubGlobal("scrollTo", () => {});
  // As newer browsers do; jsdom has none.
  Element.prototype.scrollIntoView = (() => Promise.resolve()) as unknown as Element["scrollIntoView"];
  vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("リスト on a wide screen", () => {
  it("shows everyone's topics of every list, unfinished and finished, and the lists beside them", async () => {
    open("/app/lists");
    await screen.findByRole("button", { name: /請求書の再送/ });
    expect([inSection("割当待ち"), inSection("対応中"), inSection("返事待ち"), inSection("完了")]).toEqual([["雨漏りの連絡", "課題の起票"], ["契約更新"], ["見積の返事"], ["請求書の再送"]]);
    expect(nav().getByRole("button", { name: /すべてのリスト\s*4/ }).getAttribute("aria-current")).toBe("true");
    expect(within(nav().getByRole("region", { name: "共有リスト" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("leaves out the lists with nothing to do until asked, but not a broken or chosen one", async () => {
    lists = [list("l1", "営業"), list("l2", "開発", { open: 0, sync: { status: "broken", reason: null, at: null } }), list("l3", "Gmail", { shared: false, open: 0, members: [] }), list("l4", "総務", { open: 0 })];
    open("/app/lists?list=l4");
    await screen.findByRole("region", { name: "トピック一覧" });
    const names = () => nav().getAllByRole("listitem").map((li) => li.querySelector("button")!.title);
    expect(names()).toEqual(["すべてのリスト", "営業", "開発", "総務"]);
    await userEvent.click(nav().getByRole("button", { name: "0 件のリストを表示 (1)" }));
    expect(names()).toEqual(["すべてのリスト", "営業", "開発", "総務", "Gmail"]);
    await userEvent.click(nav().getByRole("button", { name: "0 件のリストを非表示" }));
    expect(names()).not.toContain("Gmail");
  });

  it("keeps the last list, its topic and its search box on the screen until the next one arrives, then changes all at once", async () => {
    open("/app/lists");
    await screen.findByRole("button", { name: /請求書の再送/ });
    await screen.findByRole("heading", { name: "雨漏りの連絡" });
    const search = screen.getByRole("searchbox");
    const release: ((path: string) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => new Promise<Response>((resolve) => release.push((part) => input.includes(part) && resolve(answer(input, init))))));
    const arrive = (part: string) => release.forEach((r) => r(part));
    await userEvent.click(nav().getByRole("button", { name: /開発/ }));
    expect(nav().getByRole("button", { name: /開発/ }).getAttribute("aria-current")).toBe("true");
    arrive("/topics?");
    await new Promise((r) => setTimeout(r, 20));
    // The unfinished ones alone do not change it.
    expect([inSection("割当待ち"), inSection("完了")]).toEqual([["雨漏りの連絡", "課題の起票"], ["請求書の再送"]]);
    expect(screen.getByRole("heading", { name: "雨漏りの連絡" })).toBeTruthy();
    expect(screen.queryByText("読み込んでいます…")).toBeNull();
    arrive("/topics/done");
    await waitFor(() => expect(inSection("割当待ち")).toEqual([]));
    expect(inSection("対応中")).toEqual(["契約更新"]);
    // The next topic is on its way: the last one stays, out of reach.
    const last = screen.getByText("雨漏りの連絡", { selector: "h2" }).closest("article")!;
    expect(last.hasAttribute("inert")).toBe(true);
    await waitFor(() => expect(release.length).toBeGreaterThan(2));
    arrive("/threads/t3");
    expect(await screen.findByRole("heading", { name: "契約更新" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "雨漏りの連絡" })).toBeNull();
    expect(screen.getByRole("searchbox")).toBe(search);
  });

  it("goes to one list, and says how it is read and who its members are", async () => {
    const router = open("/app/lists");
    await screen.findByRole("button", { name: /契約更新/ });
    await userEvent.click(nav().getByRole("button", { name: /開発/ }));
    await waitFor(() => expect(router.state.location.search).toEqual({ list: "l2" }));
    await waitFor(() => expect(inSection("対応中")).toEqual(["契約更新"]));
    expect(inSection("割当待ち")).toEqual([]);
    expect(screen.getByText(/権限がありません。/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "メンバー 2 人" }));
    expect(within(await screen.findByRole("dialog", { name: "開発のメンバー" })).getByText("鈴木 一郎")).toBeTruthy();
  });

  it("falls back to every list for one the user is not a member of", async () => {
    open("/app/lists?list=elsewhere");
    await screen.findByRole("button", { name: /契約更新/ });
    expect(asked.filter((u) => u.pathname.endsWith("/topics")).map((u) => u.searchParams.get("list"))).toEqual([""]);
  });

  it("loads the finished ones from before on request", async () => {
    open("/app/lists");
    await screen.findByRole("button", { name: /請求書の再送/ });
    await userEvent.click(within(table().getByRole("region", { name: "完了" })).getByRole("button", { name: "さらに表示" }));
    await waitFor(() => expect(inSection("完了")).toEqual(["請求書の再送", "古い相談"]));
    expect(screen.queryByRole("button", { name: "さらに表示" })).toBeNull();
  });

  it("asks for more of a long section", async () => {
    total = { active: 250 };
    open("/app/lists");
    await screen.findByRole("button", { name: /契約更新/ });
    await userEvent.click(within(table().getByRole("region", { name: "対応中" })).getByRole("button", { name: "さらに表示" }));
    await waitFor(() => expect(asked.some((u) => u.searchParams.get("limit") === "300")).toBe(true));
  });

  it("moves a completed topic to 完了, and a reopened one back to where it belongs", async () => {
    open("/app/lists?topic=t1");
    await screen.findByRole("button", { name: /請求書の再送/ });
    await userEvent.click(await screen.findByRole("button", { name: "完了にする" }));
    expect(inSection("割当待ち")).toEqual(["課題の起票"]);
    expect(inSection("完了")).toContain("雨漏りの連絡");
    await userEvent.click(table().getByRole("button", { name: /請求書の再送/ }));
    await userEvent.click(await screen.findByRole("button", { name: "再開する" }));
    expect(inSection("割当待ち")).toContain("請求書の再送");
    await waitFor(() => expect(posts.map((p) => p.body)).toEqual([{ op: "dismiss" }, { op: "reopen" }]));
  });

  it("takes the ticked unassigned topics that can be taken here", async () => {
    open("/app/lists");
    await screen.findByRole("button", { name: /雨漏りの連絡/ });
    for (const name of ["雨漏りの連絡", "課題の起票"]) await userEvent.click(screen.getByRole("checkbox", { name: `${name}を選択` }));
    await userEvent.click(table().getByRole("button", { name: "担当する" }));
    expect(screen.getByText(/1 件を担当に設定しました。1 件は参照元で担当を設定してください/)).toBeTruthy();
    expect(inSection("対応中")).toEqual(["雨漏りの連絡", "契約更新"]);
    await waitFor(() => expect(posts).toEqual([{ path: "/threads/t1", body: { op: "claim" } }]));
  });

  it("searches on the server once the typing pauses, and narrows by assignee", async () => {
    open("/app/lists");
    await screen.findByRole("button", { name: /契約更新/ });
    await userEvent.type(screen.getByRole("searchbox"), "契約");
    await waitFor(() => expect(inSection("割当待ち")).toEqual([]));
    expect(inSection("対応中")).toEqual(["契約更新"]);
    expect(new Set(asked.filter((u) => u.pathname.endsWith("/topics")).map((u) => u.searchParams.get("q")))).toEqual(new Set(["", "契約"]));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "担当者" }), "鈴木 一郎");
    await waitFor(() => expect(asked.some((u) => u.searchParams.get("assignee") === "user-2")).toBe(true));
  });
});

describe("リスト on a phone", () => {
  it("shows one section at a time, and returns from a topic to it", async () => {
    wide = false;
    open("/app/lists");
    await userEvent.click(await screen.findByRole("button", { name: "返事待ち 1" }));
    await userEvent.click(await screen.findByRole("button", { name: /^見積の返事/ }));
    await userEvent.click(await screen.findByRole("button", { name: "リスト" }));
    expect((await screen.findByRole("button", { name: "返事待ち 1" })).getAttribute("aria-pressed")).toBe("true");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "リスト" }), "l2");
    expect(await screen.findByRole("button", { name: "返事待ち 0" })).toBeTruthy();
  });
});

describe("⌘K", () => {
  it("finds screens, lists and topics, and goes there with the keyboard", async () => {
    const router = open("/app/now");
    await waitFor(() => expect(asked.length).toBeGreaterThan(1));
    await screen.findByRole("navigation", { name: "メイン" });
    await userEvent.keyboard("{Control>}k{/Control}");
    const input = await screen.findByRole("combobox", { name: "検索と移動" });
    const options = () => screen.getAllByRole("option").map((o) => o.textContent);
    expect(options()).toEqual(["今やること画面", "提案画面", "リスト画面", "接続・連携画面"]);
    await userEvent.type(input, "契約");
    await waitFor(() => expect(options()).toContain("契約更新開発"));
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/lists"));
    expect(router.state.location.search).toEqual({ topic: "t3" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
