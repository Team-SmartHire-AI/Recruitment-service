import { ERROR_CODES, HTTP_STATUS, RESPONSE_MESSAGES } from '../constants/index';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode: number = HTTP_STATUS.INTERNAL_SERVER_ERROR,
    code: string = ERROR_CODES.INTERNAL_SERVER_ERROR,
    details?: unknown,
    isOperational = true,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  public static badRequest(
    message: string = RESPONSE_MESSAGES.BAD_REQUEST,
    code: string = ERROR_CODES.BAD_REQUEST,
    details?: unknown,
  ): AppError {
    return new AppError(message, HTTP_STATUS.BAD_REQUEST, code, details);
  }

  public static unauthorized(
    message: string = RESPONSE_MESSAGES.AUTHENTICATION_REQUIRED,
    code: string = ERROR_CODES.UNAUTHORIZED,
  ): AppError {
    return new AppError(message, HTTP_STATUS.UNAUTHORIZED, code);
  }

  public static forbidden(
    message: string = RESPONSE_MESSAGES.ORGANIZATION_PERMISSION_DENIED,
    code: string = ERROR_CODES.FORBIDDEN,
  ): AppError {
    return new AppError(message, HTTP_STATUS.FORBIDDEN, code);
  }

  public static notFound(
    message: string = RESPONSE_MESSAGES.NOT_FOUND,
    code: string = ERROR_CODES.NOT_FOUND,
  ): AppError {
    return new AppError(message, HTTP_STATUS.NOT_FOUND, code);
  }

  public static serviceUnavailable(
    message: string = RESPONSE_MESSAGES.AUTHORIZATION_SERVICE_UNAVAILABLE,
    code: string = ERROR_CODES.SERVICE_UNAVAILABLE,
  ): AppError {
    return new AppError(message, HTTP_STATUS.SERVICE_UNAVAILABLE, code);
  }

  public static gatewayTimeout(
    message: string = RESPONSE_MESSAGES.AUTHORIZATION_SERVICE_TIMEOUT,
    code: string = ERROR_CODES.GATEWAY_TIMEOUT,
  ): AppError {
    return new AppError(message, HTTP_STATUS.GATEWAY_TIMEOUT, code);
  }

  public static internal(
    message: string = RESPONSE_MESSAGES.INTERNAL_SERVER_ERROR,
    code: string = ERROR_CODES.INTERNAL_SERVER_ERROR,
  ): AppError {
    return new AppError(message, HTTP_STATUS.INTERNAL_SERVER_ERROR, code, undefined, false);
  }
}
