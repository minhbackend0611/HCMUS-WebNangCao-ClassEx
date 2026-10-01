import { Request, Response, NextFunction } from "express";
import { ZodSchema, ZodError } from "zod";
import { ValidationError, ErrorDetail } from "../errors/AppError.js";

type RequestLocation = "body" | "query" | "params";

export function validate(schema: ZodSchema, location: RequestLocation = "body") {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      const dataToValidate = req[location];
      const parsed = schema.parse(dataToValidate);
      req[location] = parsed;
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const details: ErrorDetail[] = err.issues.map((issue) => {
          const field = issue.path.length > 0 ? issue.path.join(".") : undefined;
          return {
            field,
            issue: issue.message,
          };
        });

        const locationNames = {
          body: "Invalid request body",
          query: "Invalid query parameters",
          params: "Invalid URL parameters",
        };

        return next(
          new ValidationError(
            locationNames[location],
            details
          )
        );
      }
      next(err);
    }
  };
}
