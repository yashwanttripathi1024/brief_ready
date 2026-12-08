/**
 * Single, consistent error envelope.
 * Codes: invalid_input, too_large, rate_limited, unprocessable, internal.
 */
export type ErrorCode =
  | 'invalid_input'
  | 'too_large'
  | 'rate_limited'
  | 'unprocessable'
  | 'provider_unavailable'
  | 'internal';

export interface ErrorEnvelope {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
  };
}

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly requestId: string;

  constructor(code: ErrorCode, message: string, requestId: string, statusCode?: number) {
    super(message);
    this.code = code;
    this.requestId = requestId;
    this.statusCode = statusCode ?? AppError.defaultStatus(code);
    this.name = 'AppError';
  }

  static defaultStatus(code: ErrorCode): number {
    switch (code) {
      case 'invalid_input':
        return 400;
      case 'too_large':
        return 413;
      case 'rate_limited':
        return 429;
      case 'unprocessable':
        return 422;
      case 'provider_unavailable':
        return 503;
      case 'internal':
      default:
        return 500;
    }
  }

  toEnvelope(): ErrorEnvelope {
    return {
      error: {
        code: this.code,
        message: this.message,
        requestId: this.requestId,
      },
    };
  }
}

export function envelope(code: ErrorCode, message: string, requestId: string): ErrorEnvelope {
  return {
    error: {
      code,
      message,
      requestId,
    },
  };
}
