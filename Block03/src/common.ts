import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
export const requestSchema = z
  .object({ sku: z.string().trim().min(1), quantity: z.number().int().min(1).max(2147483647) })
  .strict();
export type ReserveInput = z.infer<typeof requestSchema>;
export type Reply = { reserved: boolean; reservationId: string; available?: number };
export type RpcSchema = {
  InventoryService: any;
  InventoryClient: any;
  ReserveRequest: { encode: (message: any) => { finish: () => Uint8Array } };
  ReserveReply: { encode: (message: any) => { finish: () => Uint8Array } };
};
export const errors = {
  INVALID_ARGUMENT: { status: 400, message: 'Invalid sku or quantity' },
  INSUFFICIENT_STOCK: { status: 409, message: 'Insufficient stock' },
  INVENTORY_TIMEOUT: { status: 504, message: 'Inventory timed out' },
  INVENTORY_UNAVAILABLE: { status: 503, message: 'Inventory unavailable' },
  INTERNAL_ERROR: { status: 500, message: 'Internal error' },
} as const;
export type ErrorCode = keyof typeof errors;
export type LogEntry = { sequence: number; timestamp: string; service: string } & Record<
  string,
  unknown
>;

const recentLogEntries: LogEntry[] = [];
let logSequence = 0;

export function errorBody(code: ErrorCode) {
  return { error: { code, message: errors[code].message } };
}
export function log(service: string, event: Record<string, unknown>) {
  const entry: LogEntry = {
    sequence: ++logSequence,
    timestamp: new Date().toISOString(),
    service,
    ...event,
  };
  recentLogEntries.push(entry);
  // Keep enough context for the browser lab without allowing an unbounded memory footprint.
  if (recentLogEntries.length > 100) recentLogEntries.splice(0, recentLogEntries.length - 100);
  const row = JSON.stringify(entry);
  console.log(row);
  const file = process.env.LOG_FILE;
  if (file) {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, row + '\n');
  }
}
export function recentLogs(after = 0, limit = 50): LogEntry[] {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 100);
  return recentLogEntries.filter((entry) => entry.sequence > after).slice(-safeLimit);
}
export function requestId(value: unknown): string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : randomUUID();
}
export function encodeRequest(proto: RpcSchema, input: ReserveInput): Buffer {
  return Buffer.from(proto.ReserveRequest.encode(input).finish());
}
export function encodeReply(proto: RpcSchema, reply: Reply): Buffer {
  return Buffer.from(proto.ReserveReply.encode(reply).finish());
}
export function payload(buffer: Buffer) {
  return {
    bytes: buffer.length,
    hex: buffer.toString('hex'),
    base64: buffer.toString('base64'),
    measure: 'serialized-message',
    compression: false,
  };
}
export const delayMs = Number(process.env.INVENTORY_DELAY_MS ?? 0);
if (!Number.isFinite(delayMs) || delayMs < 0) throw new Error('Invalid INVENTORY_DELAY_MS');
export function waitBeforeCommit(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('cancelled'));
      return;
    }
    const done = () => {
      signal.removeEventListener('abort', abort);
      resolve();
    };
    const timer = setTimeout(done, ms);
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      reject(new Error('cancelled'));
    };
    signal.addEventListener('abort', abort, { once: true });
  });
}
export class Stock {
  static readonly initialQuantity = 10;

  private quantity = Stock.initialQuantity;

  reset(): number {
    this.quantity = Stock.initialQuantity;
    return this.quantity;
  }

  reserve(input: ReserveInput, signal: AbortSignal): Reply {
    if (signal.aborted) throw new Error('cancelled');
    const available = input.sku === 'A1' ? this.quantity : 0;
    if (available < input.quantity) return { reserved: false, reservationId: '', available };
    // This critical section is synchronous in a single Node process.
    this.quantity -= input.quantity;
    return { reserved: true, reservationId: randomUUID(), available: this.quantity };
  }
}
