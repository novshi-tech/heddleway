import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refused, SignedOut } from "@/lib/api";
import { NOTICE_MS, Writes } from "@/lib/writes";

let sent: string[];
let refresh: ReturnType<typeof vi.fn<() => Promise<unknown>>>;
let writes: Writes<string>;
const write = (name: string, revert = true, send: () => Promise<unknown> = async () => sent.push(name)) => ({ patch: name, send, ...(revert ? { revert: async () => sent.push(`undo ${name}`) } : {}) });
const settled = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  refresh = vi.fn(async () => {});
  writes = new Writes<string>(refresh);
});
afterEach(() => vi.useRealTimers());

describe("Writes", () => {
  it("shows the outcome at once, sends one at a time, and drops the patch when the server's data has it", async () => {
    let answer = () => {};
    let arrive = () => {};
    refresh.mockImplementation(() => new Promise<void>((r) => (arrive = r)));
    writes.do("a, b", [write("a", true, () => new Promise<void>((r) => (answer = () => (sent.push("a"), r())))), write("b")]);
    expect(writes.state()).toMatchObject({ patches: ["a", "b"], notice: { text: "a, b", undoable: true } });
    await settled();
    expect(sent).toEqual([]);
    answer();
    await settled();
    expect(sent).toEqual(["a", "b"]);
    expect(writes.state().patches).toEqual(["a", "b"]);
    arrive();
    await settled();
    expect(writes.state().patches).toEqual([]);
  });

  it("undoes a sent operation with its opposite", async () => {
    writes.do("a", [write("a")]);
    await settled();
    writes.undo();
    expect(writes.state()).toEqual({ patches: [], notice: null });
    await settled();
    expect(sent).toEqual(["a", "undo a"]);
  });

  it("holds what has no opposite until the notice goes away, and sends nothing when undone", async () => {
    writes.do("a", [write("a", false)]);
    await vi.advanceTimersByTimeAsync(NOTICE_MS - 1);
    expect(sent).toEqual([]);
    writes.undo();
    await vi.advanceTimersByTimeAsync(NOTICE_MS);
    expect(sent).toEqual([]);

    writes.do("b", [write("b", false)]);
    await vi.advanceTimersByTimeAsync(NOTICE_MS);
    expect(sent).toEqual(["b"]);
    expect(writes.state().notice).toBeNull();
  });

  it("sends a held one when the next operation, a flush or leaving the page ends its undo, and only once", async () => {
    writes.do("a", [write("a", false)]);
    writes.do("b", [write("b", false)]);
    await settled();
    expect(sent).toEqual(["a"]);
    await Promise.all([writes.flush(), vi.advanceTimersByTimeAsync(100)]);
    expect(sent).toEqual(["a", "b"]);
    writes.do("c", [write("c", false)]);
    writes.leave();
    expect(sent).toEqual(["a", "b", "c"]);
    await vi.advanceTimersByTimeAsync(NOTICE_MS);
    expect(sent).toEqual(["a", "b", "c"]);
  });

  it("brings back only the one that was refused", async () => {
    refresh.mockRejectedValue(new Error("offline"));
    writes.do("a, b", [write("a", true, () => Promise.reject(new Refused("gone", 404))), write("b")]);
    await settled();
    expect(sent).toEqual(["b"]);
    expect(writes.state()).toMatchObject({ patches: ["b"], notice: { tone: "error", undoable: false } });
  });

  it("brings back everything not sent when the server is out of reach or the session is gone", async () => {
    writes.do("a, b", [write("a", true, () => Promise.reject(new SignedOut())), write("b")]);
    await settled();
    expect(sent).toEqual([]);
    expect(writes.state()).toMatchObject({ patches: [], notice: { tone: "error", signIn: true } });
  });

  it("keeps the patches while the server's data cannot be read, and asks again", async () => {
    refresh.mockRejectedValueOnce(new Error("offline"));
    writes.do("a", [write("a")]);
    await settled();
    expect(writes.state().patches).toEqual(["a"]);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(writes.state().patches).toEqual([]);
  });
});
