import type { MiddlewareHandler } from "hono";
import { UniRateClient, type UniRateClientOptions } from "./client";
import { UniRateError } from "./errors";

/**
 * Options for {@link unirate} and {@link unirateRouter}. The `apiKey` may be
 * omitted here and instead resolved per-request from `c.env.UNIRATE_API_KEY`.
 */
export interface UniRateMiddlewareOptions extends Partial<UniRateClientOptions> {
  /**
   * Name of the environment binding to read the API key from when `apiKey`
   * is not supplied in options. Defaults to `"UNIRATE_API_KEY"`.
   */
  envKey?: string;
}

// Augment Hono's context variable map so `c.var.unirate` / `c.get("unirate")`
// are typed as a UniRateClient wherever this package is imported.
declare module "hono" {
  interface ContextVariableMap {
    unirate: UniRateClient;
  }
}

const DEFAULT_ENV_KEY = "UNIRATE_API_KEY";

/**
 * Resolve the API key from explicit options first, then from the runtime
 * environment binding (`c.env[envKey]`). Throws {@link UniRateError} if
 * neither is available.
 */
export function resolveApiKey(
  env: unknown,
  options: UniRateMiddlewareOptions,
): string {
  if (options.apiKey) return options.apiKey;
  const envKey = options.envKey ?? DEFAULT_ENV_KEY;
  const fromEnv =
    env && typeof env === "object"
      ? (env as Record<string, unknown>)[envKey]
      : undefined;
  if (typeof fromEnv === "string" && fromEnv) return fromEnv;
  throw new UniRateError(
    `UniRate API key not found — pass { apiKey } or set the "${envKey}" environment binding`,
  );
}

/**
 * Build a {@link UniRateClient} for the current request context, honouring
 * both explicit options and the environment binding.
 */
export function createClientForContext(
  env: unknown,
  options: UniRateMiddlewareOptions = {},
): UniRateClient {
  return new UniRateClient({
    ...options,
    apiKey: resolveApiKey(env, options),
  });
}

/**
 * Hono middleware that attaches a {@link UniRateClient} to the request
 * context under `c.var.unirate`. Downstream handlers can then call
 * `c.var.unirate.getRate("USD", "EUR")` etc.
 *
 * ```ts
 * import { Hono } from "hono";
 * import { unirate } from "@unirate/hono";
 *
 * const app = new Hono();
 * app.use(unirate());
 * app.get("/eur", async (c) => c.json({ rate: await c.var.unirate.getRate("USD", "EUR") }));
 * ```
 */
export function unirate(options: UniRateMiddlewareOptions = {}): MiddlewareHandler {
  return async (c, next) => {
    const client = createClientForContext(c.env, options);
    c.set("unirate", client);
    await next();
  };
}
