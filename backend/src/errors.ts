export class HttpError extends Error {
  statusCode: number;
  payload?: Record<string, unknown>;

  constructor(
    statusCode: number,
    message: string,
    payload?: Record<string, unknown>
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.payload = payload;
  }
}

export class ValidationError extends HttpError {
  constructor(message: string, payload?: Record<string, unknown>) {
    super(400, message, payload);
  }
}

export class NotFoundError extends HttpError {
  constructor(message: string) {
    super(404, message);
  }
}

export class ConflictError extends HttpError {
  constructor(message: string) {
    super(409, message);
  }
}

export class BadGatewayError extends HttpError {
  constructor(message: string, payload?: Record<string, unknown>) {
    super(502, message, payload);
  }
}

export class ServiceUnavailableError extends HttpError {
  constructor(message: string, payload?: Record<string, unknown>) {
    super(503, message, payload);
  }
}
