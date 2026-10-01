import pino from "pino";
import { pinoHttp } from "pino-http";
import pretty from "pino-pretty";
import fs from "fs";
import path from "path";

// Ensure logs directory exists
const logsDir = path.resolve(process.cwd(), "logs");
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

const fileStream = fs.createWriteStream(path.join(logsDir, "app.log"), {
  flags: "a",
});

const prettyStream = pretty({
  colorize: true,
  translateTime: "SYS:standard",
  ignore: "pid,hostname",
});

const streams = [
  { stream: prettyStream },
  { stream: fileStream },
];

export const logger = pino(
  {
    level: process.env.LOG_LEVEL || "info",
    redact: [
      "req.headers.authorization",
      "req.headers.cookie",
      "password",
      "token",
    ],
  },
  pino.multistream(streams)
);

export const httpLogger = pinoHttp({
  logger,
  genReqId: (req: any) => req.id || (req.headers["x-request-id"] as string),
  customLogLevel: (_req: any, res: any, err: any) => {
    if (res.statusCode >= 500 || err) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  serializers: {
    req: (req: any) => ({
      id: req.id,
      method: req.method,
      url: req.url,
      query: req.query,
      params: req.params,
    }),
    res: (res: any) => ({
      statusCode: res.statusCode,
    }),
  },
});
