/** Errors the API routes turn into short messages. Nothing here is a guess about a coin. */

export class UserInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserInputError";
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RateLimitError";
  }
}

export class UpstreamError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "UpstreamError";
    this.status = status;
  }
}

/** The RPC answered, but this method is switched off or not indexed. Retrying will not help. */
export class RpcUnavailable extends Error {
  /** Plain-English reason safe to show on the card. */
  readonly explanation: string;
  constructor(explanation: string, detail: string) {
    super(detail);
    this.name = "RpcUnavailable";
    this.explanation = explanation;
  }
}
