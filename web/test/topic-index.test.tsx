import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Now, Row, Suggestion, Suggestions, Topic } from "@/features/topic-index/api";
import { makeRouter } from "@/router";

const row = (id: string, title: string, more: Partial<Row> = {}): Row => ({ id, title, listId: "l1", at: "2026-12-24T00:00:00Z", due: null, named: false, same: 0, counterparts: ["佐藤 太郎"], dismissible: true, ...more });
const suggestion = (id: string, more: Partial<Suggestion> = {}): Suggestion => ({ threadId: "t1", suggestionId: id, threadTitle: "見積書の再送", listName: "メール", label: "完了にする", detail: null, reason: "返信済み", agent: "Claude", at: "2026-12-24T00:00:00Z", ...more });

let now: Now;
let suggestions: Suggestions;
let posts: { path: string; body: unknown }[];
let signedOut: boolean;
let wide: boolean;

function topic(id: string): Topic {
  const r = Object.values(now.sections).flat().find((x) => x.id === id);
  return {
    id, title: r?.title ?? "完了したトピック", list: { id: "l1", name: "メール", kind: null, shared: false }, assignees: ["山田 花子"], triage: false, counterparts: ["佐藤 太郎"], status: null, due: null, done: null,
    actions: r?.dismissible ? ["acknowledge", "dismiss"] : ["acknowledge"], source: null, agentUrl: null, suggestions: id === "t1" ? suggestions.open : [], linked: [],
    entries: [{ at: "2026-12-24T00:00:00Z", kind: "signal", fromLinked: null, signal: { direction: "inbound", from: "佐藤 太郎", to: ["山田 花子"], body: `${r?.title}の件です。`, attachments: 0 } }],
  };
}

function answer(input: string, init?: RequestInit): Response {
  if (signedOut) return Response.json({ error: "signed_out" }, { status: 401 });
  const path = input.replace("/ui/api", "").replace("/features/topic-index", "");
  if (init?.method === "POST") {
    const body = JSON.parse(String(init.body));
    posts.push({ path, body });
    const id = path.split("/")[2];
    if (body.op === "dismiss") for (const s of Object.values(now.sections)) s.splice(0, s.length, ...s.filter((r) => r.id !== id));
    if (body.items) suggestions = { ...suggestions, open: suggestions.open.filter((s) => s.suggestionId !== body.items[0].suggestionId) };
    return Response.json(body.items ? { outcomes: [{ status: body.decision }] } : { changed: true });
  }
  if (path === "/me") return Response.json({ user: { id: "user-1", name: "山田 花子" }, organization: "Acme", admin: false, tunnel: true, features: [{ name: "topic-index", displayName: "トピック索引", enabled: true, home: true }] });
  if (path === "/now") return Response.json({ ...now, suggestions: suggestions.open.length });
  if (path === "/suggestions") return Response.json(suggestions);
  if (path === "/threads/gone") return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(topic(path.split("/")[2]!));
}

function open(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = makeRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  return { router, ...render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>) };
}

const list = () => within(screen.getByRole("region", { name: "トピック一覧" }));
const titles = () => list().getAllByRole("listitem").map((li) => li.querySelector("button")!.title);

beforeEach(() => {
  now = {
    at: "2026-12-24T00:00:00Z", suggestions: 0, lists: [{ id: "l1", name: "メール", shared: false }, { id: "l2", name: "営業", shared: true }],
    sections: { mine: [row("t1", "見積書の再送", { due: { at: "2026-12-23", kind: "task", state: "overdue" } }), row("t2", "契約更新", { listId: "l2", dismissible: false })], attention: [row("t3", "請求書の宛名", { named: true })], awaiting: [], triage: [row("t4", "導入時期の問い合わせ")] },
  };
  suggestions = { open: [], accepted: [], runUrl: null };
  posts = [];
  signedOut = false;
  wide = true;
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => answer(input, init)));
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  document.querySelector("meta[name=user]")?.remove();
  vi.unstubAllGlobals();
});

describe("今やること on a wide screen", () => {
  it("shows the sections in one list and the first topic beside it", async () => {
    open("/app/now");
    expect(await screen.findByText("見積書の再送の件です。")).toBeTruthy();
    expect(titles()).toEqual(["見積書の再送", "契約更新", "請求書の宛名", "導入時期の問い合わせ"]);
    expect(list().getByRole("button", { name: /担当\s*2/ })).toBeTruthy();
  });

  it("completes a topic, goes on to the next one, and brings it back on undo", async () => {
    open("/app/now?topic=t1");
    await screen.findByText("見積書の再送の件です。");
    await userEvent.click(screen.getByRole("button", { name: "完了にする" }));
    expect(titles()).not.toContain("見積書の再送");
    expect(screen.getByRole("status").textContent).toContain("「見積書の再送」を完了にしました");
    expect(await screen.findByText("契約更新の件です。")).toBeTruthy();
    expect(posts).toEqual([{ path: "/threads/t1", body: { op: "dismiss" } }]);
    now.sections.mine.unshift(row("t1", "見積書の再送"));
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]!.body).toEqual({ op: "reopen" });
    await waitFor(() => expect(titles()).toContain("見積書の再送"));
  });

  it("moves with J and K and completes with E, but not where completing belongs to the source or while typing", async () => {
    const { router } = open("/app/now");
    await screen.findByText("見積書の再送の件です。");
    const at = () => (router.state.location.search as { topic?: string }).topic;
    await userEvent.keyboard("j");
    await waitFor(() => expect(at()).toBe("t2"));
    await userEvent.keyboard("e");
    expect(posts).toEqual([]);
    await userEvent.keyboard("k");
    await waitFor(() => expect(at()).toBe("t1"));
    await userEvent.type(screen.getByRole("searchbox"), "ej");
    expect(posts).toEqual([]);
    await userEvent.clear(screen.getByRole("searchbox"));
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard("e");
    await waitFor(() => expect(posts).toEqual([{ path: "/threads/t1", body: { op: "dismiss" } }]));
  });

  it("completes the ticked topics that can be, and says how many are left to their source", async () => {
    open("/app/now");
    await screen.findByText("見積書の再送の件です。");
    for (const name of ["見積書の再送", "契約更新"]) await userEvent.click(screen.getByRole("checkbox", { name: `${name}を選択` }));
    expect(screen.getByText("2 件を選択中")).toBeTruthy();
    await userEvent.click(list().getByRole("button", { name: "完了にする" }));
    expect(screen.getByRole("status").textContent).toContain("1 件を完了にしました。1 件は参照元で完了にしてください");
    expect(titles()).toEqual(["契約更新", "請求書の宛名", "導入時期の問い合わせ"]);
  });

  it("follows the server after an operation, also beside a topic that is gone", async () => {
    open("/app/now?topic=gone");
    await screen.findByText("トピックが見つかりません。");
    await userEvent.click(screen.getByRole("checkbox", { name: "見積書の再送を選択" }));
    await userEvent.click(list().getByRole("button", { name: "完了にする" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 100));
    now.sections.mine.unshift(row("t1", "見積書の再送"));
    await userEvent.click(screen.getByRole("button", { name: "再読み込み" }));
    await waitFor(() => expect(titles()).toContain("見積書の再送"));
  });

  it("narrows by title or counterpart, list and due date", async () => {
    open("/app/now");
    await screen.findByText("見積書の再送の件です。");
    await userEvent.type(screen.getByRole("searchbox"), "請求");
    expect(titles()).toEqual(["請求書の宛名"]);
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "リスト" }), "営業");
    expect(titles()).toEqual(["契約更新"]);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "リスト" }), "すべてのリスト");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "期限" }), "期限切れ");
    expect(titles()).toEqual(["見積書の再送"]);
  });
});

describe("今やること on a phone", () => {
  it("shows one section at a time, and opens a topic over the list and back", async () => {
    wide = false;
    open("/app/now");
    await userEvent.click(await screen.findByRole("button", { name: "割当待ち 1" }));
    await userEvent.click(await screen.findByRole("button", { name: /^導入時期の問い合わせ/ }));
    expect(await screen.findByText("導入時期の問い合わせの件です。")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "割当待ち 1" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "今やること" }));
    expect(await screen.findByRole("button", { name: "割当待ち 1" })).toBeTruthy();
  });
});

describe("What this device kept", () => {
  const servedFor = (id: string) => {
    document.querySelector("meta[name=user]")?.remove();
    const meta = Object.assign(document.createElement("meta"), { name: "user", content: id });
    document.head.append(meta);
  };

  it("shows at once, also after the session ended, but only to the same user", async () => {
    servedFor("user-1");
    open("/app/now");
    await screen.findByText("見積書の再送の件です。");
    cleanup();
    signedOut = true;
    open("/app/now");
    expect(await screen.findByText(/前回の内容を表示しています/)).toBeTruthy();
    expect(titles()).toContain("見積書の再送");
    cleanup();
    servedFor("user-2");
    open("/app/now");
    expect(await screen.findByText("サインインの有効期限が切れました。")).toBeTruthy();
    expect(screen.queryByText("見積書の再送")).toBeNull();
  });
});

describe("提案", () => {
  it("approves one or the ticked ones, and sends nothing when undone", async () => {
    suggestions.open = [suggestion("s1"), suggestion("s2", { label: "エージェントの作業: 返信する", detail: "宛先: 佐藤 太郎" }), suggestion("s3", { label: "担当する" })];
    open("/app/suggestions");
    await screen.findByText("エージェントの作業: 返信する");
    const item = (label: string) => within(screen.getByText(label).closest("li")!);
    await userEvent.click(item("担当する").getByRole("button", { name: "却下" }));
    expect(screen.queryByText("担当する")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    expect(screen.getByText("担当する")).toBeTruthy();
    expect(posts).toEqual([]);

    await userEvent.click(item("完了にする").getByRole("checkbox"));
    await userEvent.click(item("担当する").getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: "選択した提案を承認" }));
    expect(screen.getByRole("status").textContent).toContain("2 件の提案を承認しました");
    dispatchEvent(new Event("pagehide"));
    expect(posts.map((p) => p.body)).toEqual(["s1", "s3"].map((suggestionId) => ({ items: [{ threadId: "t1", suggestionId }], decision: "accepted" })));
  });

  it("sends the held decision when the page is hidden", async () => {
    suggestions.open = [suggestion("s1")];
    open("/app/suggestions");
    await userEvent.click(await screen.findByRole("button", { name: "承認" }));
    expect(posts).toEqual([]);
    const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    state.mockRestore();
    await waitFor(() => expect(posts).toHaveLength(1));
  });

  it("sends the held approvals before the agent starts", async () => {
    suggestions = { open: [suggestion("s1", { label: "エージェントの作業: 返信する" })], accepted: [suggestion("s9", { label: "エージェントの作業: 起票する" })], runUrl: "https://agent.example/new" };
    const replace = vi.fn(() => expect(posts).toHaveLength(1));
    vi.stubGlobal("open", () => ({ opener: window, location: { replace } }));
    open("/app/suggestions");
    await userEvent.click(await screen.findByRole("button", { name: "承認" }));
    await userEvent.click(screen.getByRole("button", { name: "エージェントで実行" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("https://agent.example/new"));
  });
});
