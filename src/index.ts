export {
  UniRateClient,
  isValidCurrency,
  isValidCountry,
  DEFAULT_BASE_URL,
  type UniRateClientOptions,
  type VatData,
  type VatRateResponse,
  type VatRatesResponse,
} from "./client";

export {
  unirate,
  createClientForContext,
  resolveApiKey,
  type UniRateMiddlewareOptions,
} from "./middleware";

export { unirateRouter } from "./router";

export {
  UniRateError,
  InvalidRequestError,
  AuthenticationError,
  ProRequiredError,
  InvalidCurrencyError,
  RateLimitError,
  ServiceUnavailableError,
} from "./errors";
