import { Request, Response, NextFunction } from "express";
import { AppError } from "../errors/AppError.js";
import { logger } from "./logger.js";

export function errorHandler(
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction
) {
  const requestId = req.id || (req.header("X-Request-Id") as string) || "unknown";

  // Check if it's our structured AppError
  if (err instanceof AppError) {
    const errorBody: any = {
      code: err.code,
      message: err.message,
      request_id: requestId,
    };

    if (err.details && err.details.length > 0) {
      errorBody.details = err.details;
    }

    logger.warn(
      {
        requestId,
        code: err.code,
        statusCode: err.statusCode,
        details: err.details,
      },
      `Client error [${err.code}]: ${err.message}`
    );

    return res.status(err.statusCode).json(errorBody);
  }

  // Handle SyntaxError (e.g. Malformed JSON in request body)
  if (err instanceof SyntaxError && "body" in err) {
    logger.warn({ requestId, err }, "Malformed JSON request body");
    return res.status(400).json({
      code: "VALIDATION_ERROR",
      message: "Malformed JSON syntax in request body",
      details: [{ issue: "Invalid JSON syntax" }],
      request_id: requestId,
    });
  }

  // Unexpected internal server error (e.g. Database connection lost, crash)
  // CRITICAL: Must not leak stack trace, SQL query, or sensitive credentials!
  logger.error(
    {
      requestId,
      err: {
        message: err.message,
        stack: err.stack,
        code: err.code,
      },
    },
    `Internal server error: ${err.message || "Unknown error"}`
  );

  return res.status(500).json({
    code: "INTERNAL_ERROR",
    message: "Internal server error, please try again later",
    request_id: requestId,
  });
}
