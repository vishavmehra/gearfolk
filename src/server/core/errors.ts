import type { BuildRejection, ErrorResponse, SaboteurRejection } from '../../shared/api';

/** A failure that maps to an HTTP status and an `ErrorResponse` body. */
export class ApiError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 502 | 503,
    message: string,
    readonly reason?: BuildRejection,
    readonly saboteurReason?: SaboteurRejection
  ) {
    super(message);
  }

  body(): ErrorResponse {
    const body: ErrorResponse = { error: this.message };
    if (this.reason) body.reason = this.reason;
    if (this.saboteurReason) body.saboteurReason = this.saboteurReason;
    return body;
  }
}
