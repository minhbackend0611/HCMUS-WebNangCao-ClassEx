import { Request, Response, NextFunction } from "express";
import { v4 as uuidv4 } from "uuid";

declare global {
  namespace Express {
    interface Request {
      id?: string;
    }
  }
}

export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const existingId = req.header("X-Request-Id");
  const requestId = existingId && existingId.trim() ? existingId : uuidv4();
  
  req.id = requestId;
  res.setHeader("X-Request-Id", requestId);
  next();
}
