import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../client";
import { RoomChangedError, KEEPALIVE_MAX_BODY, mergeRoomState, updateRoom } from "../rooms";
import { roomCopyStamp } from "@/lib/roomCopyStamp";

function res(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("updateRoom", () => {
  it("sends the updated_at it last read", async () => {
    const fetchMock = vi.fn().mockResolvedValue(res(200, { id: "r1", updated_at: "t2" }));
    vi.stubGlobal("fetch", fetchMock);
    await updateRoom("r1", { state: { a: 1 }, expected_updated_at: "t1" });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ state: { a: 1 }, expected_updated_at: "t1" });
  });

  it("a 409 is a RoomChangedError, whatever language its message is in", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(res(409, { detail: "Комната изменена в другом месте." })));
    await expect(updateRoom("r1", { state: {}, expected_updated_at: "t1" })).rejects.toBeInstanceOf(RoomChangedError);
  });

  it("any other error stays as it was, with its status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(res(500, { detail: "boom" })));
    const err = await updateRoom("r1", { state: {} }).catch((e) => e);
    expect(err).not.toBeInstanceOf(RoomChangedError);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(500);
    expect(err.message).toBe(JSON.stringify({ detail: "boom" }));
  });
});

describe("updateRoom on the way out (keepalive)", () => {
  it("a save sent as the page closes is a keepalive request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(res(200, { id: "r1", updated_at: "t2" }));
    vi.stubGlobal("fetch", fetchMock);
    await updateRoom("r1", { state: { a: 1 } }, { keepalive: true });
    expect(fetchMock.mock.calls[0][1].keepalive).toBe(true);
  });

  it("a body over the browser's 64 KB keepalive limit goes as a plain request (the local draft keeps it)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(res(200, { id: "r1", updated_at: "t2" }));
    vi.stubGlobal("fetch", fetchMock);
    await updateRoom("r1", { state: { big: "x".repeat(KEEPALIVE_MAX_BODY) } }, { keepalive: true });
    expect(fetchMock.mock.calls[0][1].keepalive).toBeUndefined();
  });

  it("an ordinary save is not keepalive", async () => {
    const fetchMock = vi.fn().mockResolvedValue(res(200, { id: "r1", updated_at: "t2" }));
    vi.stubGlobal("fetch", fetchMock);
    await updateRoom("r1", { state: {} });
    expect(fetchMock.mock.calls[0][1].keepalive).toBeUndefined();
  });
});

describe("updateRoom and the studio's copy stamp", () => {
  it("this tab's own write to the open room moves the stamp, so the studio's next guarded save is not refused by it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(res(200, { id: "r1", updated_at: "t9" })));
    const stamp = roomCopyStamp("r1");
    stamp.current = "t1";
    await updateRoom("r1", { room_type: "kitchen" });
    expect(stamp.current).toBe("t9");
  });

  it("a write to another room leaves the stamp alone", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(res(200, { id: "r2", updated_at: "t9" })));
    const stamp = roomCopyStamp("r1");
    stamp.current = "t1";
    await updateRoom("r2", { state: {} });
    expect(stamp.current).toBe("t1");
  });
});

describe("mergeRoomState", () => {
  it("never moves a room placed by another device during creation", async () => {
    const request = vi.fn().mockResolvedValue(res(200, { id: "r1", updated_at: "t2", state: { layoutPos: { x: 8, z: 2 } } }));
    vi.stubGlobal("fetch", request);
    await expect(mergeRoomState("r1", { layoutPos: { x: 4, z: 1 } }, 3, null)).rejects.toBeInstanceOf(RoomChangedError);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("a lost position reply is recognized only if no other design has arrived (foreign: %s)", async (foreign) => {
    const before = "2027-01-01T09:00:00Z", after = "2027-01-01T09:00:20Z";
    const stamp = roomCopyStamp("r1");
    stamp.current = before;
    const layoutPos = { x: 4, z: 1 };
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: before, state: {} }))
      .mockRejectedValueOnce(new TypeError("answer lost"))
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: after, state: { layoutPos, ...(foreign && { washers: [1] }) } })));
    const merged = mergeRoomState("r1", { layoutPos });
    if (foreign) await expect(merged).rejects.toThrow();
    else expect((await merged).updated_at).toBe(after);
    expect(stamp.current).toBe(foreign ? before : after);
  });

  it("adds the keys to the server's latest state, guarded by the updated_at it read", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: "t1", state: { designState: { wallColor: "#36a" }, washers: [1, 2] } }))
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: "t2" }));
    vi.stubGlobal("fetch", fetchMock);
    await mergeRoomState("r1", { layoutPos: { x: 1, z: 0 } });
    expect(fetchMock.mock.calls[1][1].method).toBe("PATCH");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      state: { designState: { wallColor: "#36a" }, washers: [1, 2], layoutPos: { x: 1, z: 0 } },
      expected_updated_at: "t1",
    });
  });

  it.each([
    ["the store's own: the stamp follows", "2027-01-01T09:00:00Z", "2027-01-01T09:00:20Z"],
    ["another device's: the stamp stays, and the next save asks", "2027-01-01T09:00:10Z", "2027-01-01T09:00:00Z"],
  ])("merged into a copy that is %s", async (_whose, read, after) => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: read, state: {} }))
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: "2027-01-01T09:00:20Z" })));
    const stamp = roomCopyStamp("r1");
    stamp.current = "2027-01-01T09:00:00Z";
    await mergeRoomState("r1", { layoutPos: { x: 1, z: 0 } });
    expect(stamp.current).toBe(after);
  });

  it("merged into this tab's own save, its answer still on the way: the stamp follows both", async () => {
    let answered!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn()
      .mockReturnValueOnce(new Promise<Response>((done) => { answered = done; }))
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: "2027-01-01T09:00:10Z", state: {} }))
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: "2027-01-01T09:00:20Z" })));
    const stamp = roomCopyStamp("r1");
    stamp.current = "2027-01-01T09:00:00Z";
    const own = updateRoom("r1", { name: "Zal", expected_updated_at: "2027-01-01T09:00:00Z" });
    const merged = mergeRoomState("r1", { layoutPos: { x: 1, z: 0 } });
    await new Promise((done) => setTimeout(done, 20));
    answered(res(200, { id: "r1", updated_at: "2027-01-01T09:00:10Z" }));
    await Promise.all([own, merged]);
    expect(stamp.current).toBe("2027-01-01T09:00:20Z");
  });

  it("a save landing in between is read again and merged into, not overwritten", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: "t1", state: {} }))
      .mockResolvedValueOnce(res(409, { detail: "changed" }))
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: "t2", state: { washers: [1] } }))
      .mockResolvedValueOnce(res(200, { id: "r1", updated_at: "t3" }));
    vi.stubGlobal("fetch", fetchMock);
    await mergeRoomState("r1", { layoutPos: { x: 0, z: 0 } });
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({
      state: { washers: [1], layoutPos: { x: 0, z: 0 } },
      expected_updated_at: "t2",
    });
  });
});
