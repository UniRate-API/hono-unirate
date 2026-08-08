import {
  UniRateError,
  InvalidRequestError,
  AuthenticationError,
  ProRequiredError,
  InvalidCurrencyError,
  RateLimitError,
  ServiceUnavailableError,
} from "./errors";

export const DEFAULT_BASE_URL = "https://api.unirateapi.com";
const DEFAULT_TIMEOUT_MS = 30_000;
const USER_AGENT = "@unirate/hono/0.1.0";

/** Options for constructing a {@link UniRateClient}. */
export interface UniRateClientOptions {
  /** UniRate API key. Sent as the `api_key` query parameter on every request. */
  apiKey: string;
  /** Override the API base URL (defaults to `https://api.unirateapi.com`). */
  baseUrl?: string;
  /** Inject a custom `fetch` (defaults to `globalThis.fetch`). Handy for tests. */
  fetch?: typeof fetch;
  /** Request timeout in milliseconds (default 30_000). */
  timeoutMs?: number;
}

/** One country's VAT record. */
export interface VatData {
  country_code: string;
  country_name: string;
  vat_rate: number;
}

/** Response shape for `getVatRate(country)`. */
export interface VatRateResponse {
  country: string;
  vat_data: VatData;
}

/** Response shape for `getVatRates()` (all countries). */
export interface VatRatesResponse {
  total_countries: number;
  date: string;
  vat_rates: Record<string, VatData>;
}

const upper = (code: string): string => code.trim().toUpperCase();

/** `true` if `code` is a 3-letter A–Z currency code. */
export function isValidCurrency(code: string): boolean {
  return /^[A-Z]{3}$/.test(upper(code));
}

/** `true` if `code` is a 2-letter A–Z ISO-3166 country code. */
export function isValidCountry(code: string): boolean {
  return /^[A-Z]{2}$/.test(upper(code));
}

const toNum = (v: unknown): number => {
  const n = typeof v === "string" ? Number.parseFloat(v) : (v as number);
  if (!Number.isFinite(n)) throw new UniRateError(`Non-numeric value: ${String(v)}`);
  return n;
};

const toRates = (raw: Record<string, unknown>): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) out[k] = toNum(v);
  return out;
};

/**
 * A tiny, dependency-free UniRate API client. Only free-tier endpoints are
 * exposed: rates, convert, currencies, and VAT. It uses the native `fetch`
 * available on every modern Hono runtime (Workers, Bun, Node 18+, Deno).
 */
export class UniRateClient {
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;

  constructor(opts: UniRateClientOptions) {
    if (!opts.apiKey) throw new UniRateError("apiKey is required");
    this.#apiKey = opts.apiKey;
    this.#baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.#fetch = opts.fetch ?? globalThis.fetch;
    this.#timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (typeof this.#fetch !== "function") {
      throw new UniRateError("global fetch is unavailable; pass `fetch` explicitly");
    }
  }

  async #get<T>(
    path: string,
    params: Record<string, string | number | undefined>,
  ): Promise<T> {
    const url = new URL(this.#baseUrl + path);
    url.searchParams.set("api_key", this.#apiKey);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.#timeoutMs);

    let res: Response;
    try {
      res = await this.#fetch(url.toString(), {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        signal: ctrl.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const msg = err instanceof Error ? err.message : String(err);
      throw new UniRateError(`Request to ${path} failed: ${msg}`);
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        if (!res.ok) throw new UniRateError(`HTTP ${res.status} from ${path}`, res.status, text);
        throw new UniRateError(`Non-JSON response from ${path}`, res.status, text);
      }
    }

    if (!res.ok) {
      const detail =
        body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error
          : undefined;
      switch (res.status) {
        case 400:
          throw new InvalidRequestError(detail, body);
        case 401:
          throw new AuthenticationError(detail, body);
        case 403:
          throw new ProRequiredError(detail, body);
        case 404:
          throw new InvalidCurrencyError(detail, body);
        case 429:
          throw new RateLimitError(detail, body);
        case 503:
          throw new ServiceUnavailableError(detail, body);
        default:
          throw new UniRateError(detail ?? `HTTP ${res.status} from ${path}`, res.status, body);
      }
    }

    return body as T;
  }

  /**
   * Current exchange rate(s). With `to`, returns a single number; without
   * `to`, returns a `{ [code]: number }` map of all rates for `from`.
   */
  async getRate(from = "USD", to?: string): Promise<number | Record<string, number>> {
    const params: Record<string, string | undefined> = { from: upper(from) };
    if (to !== undefined) params.to = upper(to);
    const raw = await this.#get<{
      rate?: string | number;
      rates?: Record<string, string | number>;
    }>("/api/rates", params);
    if (to !== undefined) {
      if (raw.rate === undefined) throw new UniRateError("Malformed /api/rates response", undefined, raw);
      return toNum(raw.rate);
    }
    if (!raw.rates) throw new UniRateError("Malformed /api/rates response", undefined, raw);
    return toRates(raw.rates);
  }

  /** Convert `amount` of `from` into `to`. Returns the converted number. */
  async convert(to: string, amount = 1, from = "USD"): Promise<number> {
    const raw = await this.#get<{ result?: string | number }>("/api/convert", {
      from: upper(from),
      to: upper(to),
      amount,
    });
    if (raw.result === undefined) throw new UniRateError("Malformed /api/convert response", undefined, raw);
    return toNum(raw.result);
  }

  /** List all supported currency codes. */
  async getSupportedCurrencies(): Promise<string[]> {
    const raw = await this.#get<{ currencies?: string[] }>("/api/currencies", {});
    if (!Array.isArray(raw.currencies)) {
      throw new UniRateError("Malformed /api/currencies response", undefined, raw);
    }
    return raw.currencies;
  }

  /** VAT rates for every country. */
  async getVatRates(): Promise<VatRatesResponse> {
    return this.#get<VatRatesResponse>("/api/vat/rates", {});
  }

  /** VAT record for a single ISO-3166 alpha-2 `country`. */
  async getVatRate(country: string): Promise<VatRateResponse> {
    return this.#get<VatRateResponse>("/api/vat/rates", { country: upper(country) });
  }
}
