import { describe, it, expect, vi, afterEach } from "vitest";
import { Hono } from "hono";
import { unirate, resolveApiKey, createClientForContext } from "../src/middleware";
import { UniRateClient } from "../src/client";
import { UniRateError } from "../src/errors";

function stubFetch(body: unknown, status = 200): ReturnType<typeof vi.fn> {
  const mock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
  vi.stubGlobal("fetch", mock);
  return mock;
}

afterEach(() => vi.unstubAllGlobals());

describe("unirate() middleware", () => {
  it("attaches a UniRateClient to c.var.unirate", async () => {
    stubFetch({ rate: "0.92" });
    const app = new Hono<{ Bindings: { UNIRATE_API_KEY: string } }>();
    app.use(unirate());
    app.get("/", (c) => {
      expect(c.var.unirate).toBeInstanceOf(UniRateClient);
      return c.json({ ok: true });
    });
    const res = await app.request("/", {}, { UNIRATE_API_KEY: "test-key" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("client from middleware can call the API and uses the env key", async () => {
    const spy = stubFetch({ rate: "0.92" });
    const app = new Hono<{ Bindings: { UNIRATE_API_KEY: string } }>();
    app.use(unirate());
    app.get("/eur", async (c) => c.json({ rate: await c.var.unirate.getRate("USD", "EUR") }));
    const res = await app.request("/eur", {}, { UNIRATE_API_KEY: "env-key" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rate: 0.92 });
    const url = new URL(spy.mock.calls[0][0] as string);
    expect(url.searchParams.get("api_key")).toBe("env-key");
  });

  it("prefers an explicit apiKey option over the env binding", async () => {
    const spy = stubFetch({ rate: "0.92" });
    const app = new Hono();
    app.use(unirate({ apiKey: "explicit-key" }));
    app.get("/", async (c) => c.json({ rate: await c.var.unirate.getRate("USD", "EUR") }));
    await app.request("/", {}, { UNIRATE_API_KEY: "env-key" });
    const url = new URL(spy.mock.calls[0][0] as string);
    expect(url.searchParams.get("api_key")).toBe("explicit-key");
  });

  it("supports a custom envKey", async () => {
    const spy = stubFetch({ rate: "0.92" });
    const app = new Hono();
    app.use(unirate({ envKey: "MY_KEY" }));
    app.get("/", async (c) => c.json({ rate: await c.var.unirate.getRate("USD", "EUR") }));
    await app.request("/", {}, { MY_KEY: "custom-env-key" });
    const url = new URL(spy.mock.calls[0][0] as string);
    expect(url.searchParams.get("api_key")).toBe("custom-env-key");
  });
});

describe("resolveApiKey()", () => {
  it("returns the option apiKey when present", () => {
    expect(resolveApiKey({ UNIRATE_API_KEY: "env" }, { apiKey: "opt" })).toBe("opt");
  });

  it("falls back to the env binding", () => {
    expect(resolveApiKey({ UNIRATE_API_KEY: "env" }, {})).toBe("env");
  });

  it("throws UniRateError when no key can be resolved", () => {
    expect(() => resolveApiKey({}, {})).toThrow(UniRateError);
    expect(() => resolveApiKey(undefined, {})).toThrow(/API key not found/);
  });
});

describe("createClientForContext()", () => {
  it("builds a client with the resolved key", () => {
    const client = createClientForContext({ UNIRATE_API_KEY: "k" }, {});
    expect(client).toBeInstanceOf(UniRateClient);
  });

  it("throws when the key is missing", () => {
    expect(() => createClientForContext({}, {})).toThrow(UniRateError);
  });
});
