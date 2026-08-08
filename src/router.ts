import { Hono } from "hono";
import type { Context } from "hono";
import { isValidCurrency, isValidCountry } from "./client";
import { createClientForContext, type UniRateMiddlewareOptions } from "./middleware";
import { UniRateError } from "./errors";

/** JSON error status codes the router can emit. */
type ErrorStatus = 400 | 401 | 403 | 404 | 429 | 500 | 502 | 503;

function errorJson(c: Context, message: string, status: ErrorStatus) {
  return c.json({ error: message }, status);
}

/**
 * Map a thrown {@link UniRateError} onto an HTTP status + JSON body. Upstream
 * UniRate statuses are mirrored; transport/unknown failures become 502.
 */
function handleError(c: Context, err: unknown) {
  if (err instanceof UniRateError) {
    switch (err.status) {
      case 400:
        return errorJson(c, err.message || "Invalid request parameters", 400);
      case 401:
        return errorJson(c, err.message || "Missing or invalid API key", 401);
      case 403:
        return errorJson(c, err.message || "Endpoint requires a Pro subscription", 403);
      case 404:
        return errorJson(c, err.message || "Currency not found or no data available", 404);
      case 429:
        return errorJson(c, err.message || "Rate limit exceeded", 429);
      case 503:
        return errorJson(c, err.message || "Service unavailable", 503);
      case undefined:
        // Transport/timeout/malformed — no upstream status. This includes a
        // missing API key, which is a server-side misconfiguration (500).
        if (/api key not found/i.test(err.message)) {
          return errorJson(c, err.message, 500);
        }
        return errorJson(c, "UniRate upstream error", 502);
      default:
        return errorJson(c, err.message || "UniRate upstream error", 502);
    }
  }
  return errorJson(c, "UniRate upstream error", 502);
}

/**
 * Build a Hono sub-app exposing UniRate as clean JSON endpoints. Mount it on
 * any path; the API key stays server-side.
 *
 * Routes:
 * - `GET /rate?from=&to=`        — single rate, or all rates for `from`
 * - `GET /convert?from=&to=&amount=` — convert an amount
 * - `GET /currencies`           — supported currency codes
 * - `GET /vat?country=`         — VAT rate(s)
 *
 * ```ts
 * import { Hono } from "hono";
 * import { unirateRouter } from "@unirate/hono";
 *
 * const app = new Hono();
 * app.route("/api/unirate", unirateRouter());
 * ```
 */
export function unirateRouter(options: UniRateMiddlewareOptions = {}): Hono {
  const router = new Hono();

  router.get("/rate", async (c) => {
    const fromRaw = c.req.query("from") ?? "USD";
    if (!isValidCurrency(fromRaw)) {
      return errorJson(c, `Invalid currency code: ${fromRaw}`, 400);
    }
    const toRaw = c.req.query("to");
    if (toRaw !== undefined && !isValidCurrency(toRaw)) {
      return errorJson(c, `Invalid currency code: ${toRaw}`, 400);
    }
    try {
      const client = createClientForContext(c.env, options);
      const result = await client.getRate(fromRaw, toRaw);
      return typeof result === "number"
        ? c.json({ rate: result })
        : c.json({ rates: result });
    } catch (err) {
      return handleError(c, err);
    }
  });

  router.get("/convert", async (c) => {
    const fromRaw = c.req.query("from") ?? "USD";
    if (!isValidCurrency(fromRaw)) {
      return errorJson(c, `Invalid currency code: ${fromRaw}`, 400);
    }
    const toRaw = c.req.query("to");
    if (toRaw === undefined || !isValidCurrency(toRaw)) {
      return errorJson(c, 'Missing or invalid "to" parameter', 400);
    }
    const amountRaw = c.req.query("amount") ?? "1";
    const amount = Number.parseFloat(amountRaw);
    if (!Number.isFinite(amount) || amount <= 0) {
      return errorJson(c, 'Invalid "amount" parameter — must be a positive number', 400);
    }
    try {
      const client = createClientForContext(c.env, options);
      const result = await client.convert(toRaw, amount, fromRaw);
      return c.json({ result });
    } catch (err) {
      return handleError(c, err);
    }
  });

  router.get("/currencies", async (c) => {
    try {
      const client = createClientForContext(c.env, options);
      const currencies = await client.getSupportedCurrencies();
      return c.json({ currencies });
    } catch (err) {
      return handleError(c, err);
    }
  });

  router.get("/vat", async (c) => {
    const country = c.req.query("country");
    if (country !== undefined && !isValidCountry(country)) {
      return errorJson(c, `Invalid country code: ${country}`, 400);
    }
    try {
      const client = createClientForContext(c.env, options);
      const result = country ? await client.getVatRate(country) : await client.getVatRates();
      return c.json(result);
    } catch (err) {
      return handleError(c, err);
    }
  });

  return router;
}
