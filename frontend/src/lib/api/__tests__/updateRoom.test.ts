import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../client";
import { RoomChangedError, mergeRoomState, updateRoom } from "../rooms";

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

describe("mergeRoomState", () => {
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
