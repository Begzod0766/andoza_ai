import { beforeEach, describe, expect, it } from "vitest";
import { PRICES, VISITOR_KEY, getVisitor, sourceFromSearch } from "@/lib/waitlist";

beforeEach(() => localStorage.clear());

describe("sourceFromSearch", () => {
  it("reads utm_source, lower-cased", () => {
    expect(sourceFromSearch("?utm_source=ZHK-Chat")).toBe("zhk-chat");
  });
  it("falls back to src (marketing.md links)", () => {
    expect(sourceFromSearch("?src=diaspora")).toBe("diaspora");
  });
  it("drops anything that is not a plain tag", () => {
    expect(sourceFromSearch("?utm_source=%3Cscript%3E")).toBeNull();
    expect(sourceFromSearch("")).toBeNull();
  });
});

describe("getVisitor", () => {
  it("prices are the two under test", () => {
    expect(PRICES).toEqual({ a: 39000, b: 59000 });
  });

  it("keeps the same variant and id on every later visit", () => {
    const first = getVisitor("", () => 0.9);
    for (let i = 0; i < 5; i++) {
      const again = getVisitor("", () => 0.1);
      expect(again.variant).toBe(first.variant);
      expect(again.id).toBe(first.id);
    }
  });

  it("splits new visitors between both variants", () => {
    localStorage.clear();
    expect(getVisitor("", () => 0.2).variant).toBe("a");
    localStorage.clear();
    expect(getVisitor("", () => 0.7).variant).toBe("b");
  });

  it("makes a UUID the server accepts", () => {
    expect(getVisitor("").id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("keeps the first source when a later link has none", () => {
    expect(getVisitor("?utm_source=usta").source).toBe("usta");
    expect(getVisitor("").source).toBe("usta");
    expect(getVisitor("?utm_source=diaspora").source).toBe("usta");
  });

  it("ignores a tampered record", () => {
    localStorage.setItem(VISITOR_KEY, JSON.stringify({ id: "x", variant: "z" }));
    const v = getVisitor("", () => 0.2);
    expect(v.variant).toBe("a");
    expect(v.id).not.toBe("x");
  });

  it("still works when storage throws (private mode)", () => {
    const real = localStorage.getItem;
    localStorage.getItem = () => { throw new Error("blocked"); };
    try {
      const v = getVisitor("", () => 0.7);
      expect(v.variant).toBe("b");
      expect(getVisitor("", () => 0.1).variant).toBe("b"); // same tab: kept in memory
    } finally {
      localStorage.getItem = real;
    }
  });
});
