export interface ApiErrorPayload {
  errorCode: string;
  message: string;
  details?: Record<string, unknown>;
}

export class ApiError extends Error {
  readonly errorCode: string;
  readonly httpStatus: number;
  readonly extra?: Record<string, unknown>;

  constructor(
    errorCode: string,
    message: string,
    httpStatus: number,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
    this.errorCode = errorCode;
    this.httpStatus = httpStatus;
    this.extra = extra;
  }

  asPayload(): ApiErrorPayload {
    return {
      errorCode: this.errorCode,
      message: this.message,
      ...(this.extra ? { details: this.extra } : {}),
    };
  }
}

export class BadRequestError extends ApiError {
  constructor(message: string, extra?: Record<string, unknown>) {
    super('BAD_REQUEST', message, 400, extra);
  }
}

export class LoadError extends ApiError {
  constructor(message: string, extra?: Record<string, unknown>) {
    super('LOAD_FAILED', message, 500, extra);
  }
}
