export interface ErrorDetail {
  field?: string;
  issue: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ErrorDetail[];

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: ErrorDetail[]
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: ErrorDetail[]) {
    super(400, "VALIDATION_ERROR", message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(code: "CART_NOT_FOUND" | "ITEM_NOT_FOUND", message: string) {
    super(404, code, message);
  }
}

export class ConflictError extends AppError {
  constructor(
    code: "INSUFFICIENT_STOCK" | "ITEM_ALREADY_IN_CART" | "CART_CLOSED",
    message: string
  ) {
    super(409, code, message);
  }
}

export class UnprocessableEntityError extends AppError {
  constructor(code: "PRODUCT_UNAVAILABLE", message: string) {
    super(422, code, message);
  }
}

export class InternalServerError extends AppError {
  constructor(message = "Internal server error, please try again later") {
    super(500, "INTERNAL_ERROR", message);
  }
}
