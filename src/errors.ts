/**
 * Error types thrown by the internal UniRate client. All inherit from
 * {@link UniRateError} so callers can catch the base type and inspect
 * `status`/`body`, or match on the specific subclass.
 */
export class UniRateError extends Error {
  readonly status?: number;
  readonly body?: unknown;
  constructor(message: string, status?: number, body?: unknown) {
    super(message);
    this.name = "UniRateError";
    this.status = status;
    this.body = body;
  }
}

export class InvalidRequestError extends UniRateError {
  constructor(message = "Invalid request parameters", body?: unknown) {
    super(message, 400, body);
    this.name = "InvalidRequestError";
  }
}

export class AuthenticationError extends UniRateError {
  constructor(message = "Missing or invalid API key", body?: unknown) {
    super(message, 401, body);
    this.name = "AuthenticationError";
  }
}

export class ProRequiredError extends UniRateError {
  constructor(message = "Endpoint requires a Pro subscription", body?: unknown) {
    super(message, 403, body);
    this.name = "ProRequiredError";
  }
}

export class InvalidCurrencyError extends UniRateError {
  constructor(message = "Currency not found or no data available", body?: unknown) {
    super(message, 404, body);
    this.name = "InvalidCurrencyError";
  }
}

export class RateLimitError extends UniRateError {
  constructor(message = "Rate limit exceeded", body?: unknown) {
    super(message, 429, body);
    this.name = "RateLimitError";
  }
}

export class ServiceUnavailableError extends UniRateError {
  constructor(message = "Service unavailable", body?: unknown) {
    super(message, 503, body);
    this.name = "ServiceUnavailableError";
  }
}
