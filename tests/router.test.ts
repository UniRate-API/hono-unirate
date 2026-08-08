import { describe, it, expect, vi, afterEach } from "vitest";
import { Hono } from "hono";
import { unirateRouter } from "../src/router";

const ENV = { UNIRATE_API_KEY: "test-key" };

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

/** Mount the router under /api and return the parent app. */
function makeApp(opts = {}) {
  const app = new Hono();
  app.route("/api", unirateRouter(opts));
  return app;
}

afterEach(() => vi.unstubAllGlobals());

describe("GET /rate", () => {
  it("returns a single rate for a currency pair", async () => {
    const spy = stubFetch({ rate: "0.92" });
    const res = await makeApp().request("/api/rate?from=USD&to=EUR", {}, ENV);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rate: 0.92 });
    const url = new URL(spy.mock.calls[0][0] as string);
    expect(url.searchParams.get("from")).toBe("USD");
    expect(url.searchParams.get("to")).toBe("EUR");
    expect(url.searchParams.get("api_key")).toBe("test-key");
  });

  it("defaults from to USD when omitted", async () => {
    const spy = stubFetch({ rate: "0.92" });
    await makeApp().request("/api/rate?to=EUR", {}, ENV);
    const url = new URL(spy.mock.calls[0][0] as string);
    expect(url.searchParams.get("from")).toBe("USD");
  });

  it("returns all rates when to is omitted", async () => {
    stubFetch({ rates: { EUR: "0.92", GBP: "0.79" } });
    const res = await makeApp().request("/api/rate", {}, ENV);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { rates: Record<string, number> };
    expect(json.rates).toEqual({ EUR: 0.92, GBP: 0.79 });
  });

  it("uppercases currency codes", async () => {
    const spy = stubFetch({ rate: "0.92" });
    await makeApp().request("/api/rate?from=usd&to=eur", {}, ENV);
    const url = new URL(spy.mock.calls[0][0] as string);
    expect(url.searchParams.get("from")).toBe("USD");
    expect(url.searchParams.get("to")).toBe("EUR");
  });

  it("returns 400 on invalid from code", async () => {
    const res = await makeApp().request("/api/rate?from=INVALID", {}, ENV);
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(typeof json.error).toBe("string");
  });

  it("returns 400 on invalid to code", async () => {
    const res = await makeApp().request("/api/rate?to=12", {}, ENV);
    expect(res.status).toBe(400);
  });

  it("sends Accept: application/json header", async () => {
    const spy = stubFetch({ rate: "0.92" });
    await makeApp().request("/api/rate?to=EUR", {}, ENV);
    const init = spy.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>).Accept).toBe("application/json");
  });

  it("does not leak api_key in the response body", async () => {
    stubFetch({ rate: "0.92" });
    const res = await makeApp().request("/api/rate?to=EUR", {}, ENV);
    expect(await res.text()).not.toContain("test-key");
  });
});

describe("GET /convert", () => {
  it("converts with explicit params", async () => {
    const spy = stubFetch({ result: "92.50" });
    const res = await makeApp().request("/api/convert?from=USD&to=EUR&amount=100", {}, ENV);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ result: 92.5 });
    const url = new URL(spy.mock.calls[0][0] as string);
    expect(url.searchParams.get("amount")).toBe("100");
    expect(url.searchParams.get("to")).toBe("EUR");
  });

  it("defaults from=USD and amount=1", async () => {
    const spy = stubFetch({ result: "0.92" });
    await makeApp().request("/api/convert?to=EUR", {}, ENV);
    const url = new URL(spy.mock.calls[0][0] as string);
    expect(url.searchParams.get("from")).toBe("USD");
    expect(url.searchParams.get("amount")).toBe("1");
  });

  it("returns 400 when to is missing", async () => {
    const res = await makeApp().request("/api/convert?from=USD", {}, ENV);
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain('"to"');
  });

  it("returns 400 on non-numeric amount", async () => {
    const res = await makeApp().request("/api/convert?to=EUR&amount=abc", {}, ENV);
    expect(res.status).toBe(400);
  });

  it("returns 400 on non-positive amount", async () => {
    const res = await makeApp().request("/api/convert?to=EUR&amount=-5", {}, ENV);
    expect(res.status).toBe(400);
  });

  it("does not leak api_key in the response body", async () => {
    stubFetch({ result: "0.92" });
    const res = await makeApp().request("/api/convert?to=EUR", {}, ENV);
    expect(await res.text()).not.toContain("test-key");
  });
});

describe("GET /currencies", () => {
  it("returns the currency list", async () => {
    stubFetch({ currencies: ["USD", "EUR", "GBP"] });
    const res = await makeApp().request("/api/currencies", {}, ENV);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { currencies: string[] };
    expect(json.currencies).toContain("USD");
  });

  it("sends Accept: application/json header", async () => {
    const spy = stubFetch({ currencies: [] });
    await makeApp().request("/api/currencies", {}, ENV);
    const init = spy.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>).Accept).toBe("application/json");
  });
});

describe("GET /vat", () => {
  it("returns all VAT rates when no country is given", async () => {
    stubFetch({
      total_countries: 1,
      date: "2026-07-20",
      vat_rates: { DE: { country_code: "DE", country_name: "Germany", vat_rate: 19 } },
    });
    const res = await makeApp().request("/api/vat", {}, ENV);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { vat_rates: Record<string, unknown> };
    expect(json.vat_rates.DE).toBeDefined();
  });

  it("returns a single country's VAT and uppercases the code", async () => {
    const spy = stubFetch({
      country: "DE",
      vat_data: { country_code: "DE", country_name: "Germany", vat_rate: 19 },
    });
    const res = await makeApp().request("/api/vat?country=de", {}, ENV);
    expect(res.status).toBe(200);
    const url = new URL(spy.mock.calls[0][0] as string);
    expect(url.searchParams.get("country")).toBe("DE");
  });

  it("returns 400 on an invalid country code", async () => {
    const res = await makeApp().request("/api/vat?country=DEU", {}, ENV);
    expect(res.status).toBe(400);
  });
});

describe("error mapping", () => {
  it("maps upstream 400 to 400", async () => {
    stubFetch({ error: "Invalid request parameters" }, 400);
    const res = await makeApp().request("/api/rate?to=EUR", {}, ENV);
    expect(res.status).toBe(400);
  });

  it("maps upstream 401 to 401", async () => {
    stubFetch({ error: "Unauthorized" }, 401);
    const res = await makeApp().request("/api/rate?to=EUR", {}, ENV);
    expect(res.status).toBe(401);
    const json = (await res.json()) as { error: string };
    expect(typeof json.error).toBe("string");
  });

  it("maps upstream 403 (Pro-gated) to 403", async () => {
    stubFetch({ error: "Endpoint requires a Pro subscription" }, 403);
    const res = await makeApp().request("/api/rate?to=EUR", {}, ENV);
    expect(res.status).toBe(403);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain("Pro");
  });

  it("maps upstream 404 to 404", async () => {
    stubFetch({ error: "Currency not found" }, 404);
    const res = await makeApp().request("/api/rate?to=EUR", {}, ENV);
    expect(res.status).toBe(404);
  });

  it("maps upstream 429 to 429 and surfaces the upstream detail", async () => {
    stubFetch({ error: "Too many requests" }, 429);
    const res = await makeApp().request("/api/rate?to=EUR", {}, ENV);
    expect(res.status).toBe(429);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("Too many requests");
  });

  it("falls back to the default 429 message when upstream gives no detail", async () => {
    stubFetch({}, 429);
    const res = await makeApp().request("/api/rate?to=EUR", {}, ENV);
    expect(res.status).toBe(429);
    const json = (await res.json()) as { error: string };
    expect(json.error.toLowerCase()).toContain("rate limit");
  });

  it("maps upstream 503 to 503", async () => {
    stubFetch({ error: "Service unavailable" }, 503);
    const res = await makeApp().request("/api/currencies", {}, ENV);
    expect(res.status).toBe(503);
  });

  it("maps an unmapped upstream 5xx to 502", async () => {
    stubFetch({ error: "Internal error" }, 500);
    const res = await makeApp().request("/api/rate?to=EUR", {}, ENV);
    expect(res.status).toBe(502);
  });

  it("maps a network/transport failure to 502", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("ECONNRESET"));
    vi.stubGlobal("fetch", mock);
    const res = await makeApp().request("/api/rate?to=EUR", {}, ENV);
    expect(res.status).toBe(502);
  });

  it("returns 500 when the API key is missing from options and env", async () => {
    stubFetch({ rate: "0.92" });
    const res = await makeApp().request("/api/rate?to=EUR", {}, {});
    expect(res.status).toBe(500);
    const json = (await res.json()) as { error: string };
    expect(json.error).toMatch(/API key not found/);
  });

  it("uses an explicit apiKey option, bypassing the env binding", async () => {
    const spy = stubFetch({ rate: "0.92" });
    const app = makeApp({ apiKey: "opt-key" });
    await app.request("/api/rate?to=EUR", {}, {});
    const url = new URL(spy.mock.calls[0][0] as string);
    expect(url.searchParams.get("api_key")).toBe("opt-key");
  });
});
