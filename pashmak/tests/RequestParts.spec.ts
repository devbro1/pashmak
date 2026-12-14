import { describe, expect, test } from "vitest";
import { getRequestPart, parseCookies } from "../src/router.mjs";

describe("parseCookies", () => {
  test("parses, trims, unquotes and decodes cookies", () => {
    expect(
      parseCookies('sid=abc; theme="dark" ; name=J%C3%B6rg; bad=%E0%A4%A'),
    ).toEqual({ sid: "abc", theme: "dark", name: "Jörg", bad: "%E0%A4%A" });
  });

  test("keeps the first value of a repeated cookie and skips broken pairs", () => {
    expect(parseCookies("a=1; a=2; noequals; =x")).toEqual({ a: "1" });
  });

  test("ignores cookies named like Object.prototype properties", () => {
    const cookies = parseCookies(
      "__proto__=x; constructor=y; toString=z; hasOwnProperty=w; ok=1",
    );
    expect(cookies).toEqual({ ok: "1" });
    expect(Object.getPrototypeOf(cookies)).toBe(Object.prototype);
    expect(typeof cookies.toString).toBe("function");
  });

  test("handles a missing header", () => {
    expect(parseCookies(undefined)).toEqual({});
  });
});

describe("getRequestPart", () => {
  const request: any = {
    body: { name: "pashmak" },
    params: { id: "7" },
    query: { page: "2" },
    headers: { host: "example.com", cookie: "sid=abc" },
  };

  test.each([
    ["body", { name: "pashmak" }],
    ["params", { id: "7" }],
    ["query", { page: "2" }],
    ["headers", { host: "example.com", cookie: "sid=abc" }],
    ["cookies", { sid: "abc" }],
  ] as const)("returns %s", (part, expected) => {
    expect(getRequestPart(request, part)).toEqual(expected);
  });

  test("returns copies, so validators cannot change the request", () => {
    const query = getRequestPart(request, "query") as Record<string, string>;
    query.page = "3";
    expect(request.query.page).toBe("2");
  });

  test("returns empty objects for missing parts", () => {
    expect(getRequestPart({} as any, "query")).toEqual({});
    expect(getRequestPart({} as any, "cookies")).toEqual({});
  });

  test("rejects unknown parts", () => {
    expect(() => getRequestPart(request, "files" as any)).toThrow(
      /unknown request part/,
    );
  });
});
