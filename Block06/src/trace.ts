import { AsyncLocalStorage } from "node:async_hooks";
import { EventEmitter } from "node:events";
export type Step = {
  id: number;
  requestId: string;
  generation: number;
  phase: string;
  from: string;
  to: string;
  protocol: string;
  label: string;
  at: string;
  duration?: number;
  request?: any;
  response?: any;
  status?: any;
  final?: boolean;
  result?: string;
};
export const scope = new AsyncLocalStorage<{
  id: string;
  generation: number;
  phase: string;
}>();
export const events = new EventEmitter();
events.setMaxListeners(50);
export let traces: Step[] = [];
let serial = 0;
export function emit(
  step: Omit<Step, "id" | "requestId" | "generation" | "phase" | "at">,
) {
  const ctx = scope.getStore();
  if (!ctx) return;
  const item = {
    ...ctx,
    requestId: ctx.id,
    ...step,
    id: ++serial,
    at: new Date().toISOString(),
  };
  traces.push(item);
  const ids = [...new Set(traces.map((t) => t.requestId))];
  if (ids.length > 100)
    traces = traces.filter((t) => ids.slice(-100).includes(t.requestId));
  events.emit("step", item);
}
export function clear() {
  traces = [];
}
export async function measured<T>(
  step: Parameters<typeof emit>[0],
  fn: () => Promise<T>,
) {
  const start = performance.now();
  emit({ ...step, label: step.label + " request" });
  try {
    const r = await fn();
    emit({
      ...step,
      from: step.to,
      to: step.from,
      label: step.label + " response",
      response: r,
      duration: performance.now() - start,
      status: "OK",
    });
    return r;
  } catch (e: any) {
    emit({
      ...step,
      from: step.to,
      to: step.from,
      label: step.label + " error",
      response: { error: e.message, code: e.code },
      duration: performance.now() - start,
      status: "ERROR",
    });
    throw e;
  }
}
