/** An error that already knows which HTTP status our API should answer with. */
export class HttpError extends Error {
  readonly status: number;
  /** Status OpenF1 returned, when the error came from upstream. */
  readonly upstreamStatus: number | undefined;

  constructor(status: number, message: string, upstreamStatus?: number) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.upstreamStatus = upstreamStatus;
  }
}
