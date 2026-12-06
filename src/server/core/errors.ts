import type { BuildRejection, ErrorResponse } from '../../shared/api';

/** A failure that maps to an HTTP status and an `ErrorResponse` body. */
export class ApiError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 502 | 503,
    message: string,
    readonly reason?: BuildRejection
  ) {
    super(message);
  }

  body(): ErrorResponse {
    return this.reason ? { error: this.message, reason: this.reason } : { error: this.message };
  }
}
