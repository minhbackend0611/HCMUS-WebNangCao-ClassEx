import type { TraceMetrics } from './types.js';

interface TraceEntry {
  traceId: string;
  createdAt: number;
  clientRequests: number;
  serviceCalls: {
    userService: number;
    orderService: number;
    productService: number;
  };
  dbQueries: {
    userDb: number;
    orderDb: number;
    productDb: number;
  };
  callEvents: Array<{
    timestamp: number;
    service: string;
    endpoint: string;
    params?: any;
  }>;
  queryEvents: Array<{
    timestamp: number;
    db: string;
    sql: string;
  }>;
}

class TraceTracker {
  private traces = new Map<string, TraceEntry>();

  public getOrCreate(traceId?: string): TraceEntry {
    const id = traceId || `tr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    let entry = this.traces.get(id);
    if (!entry) {
      entry = {
        traceId: id,
        createdAt: Date.now(),
        clientRequests: 0,
        serviceCalls: {
          userService: 0,
          orderService: 0,
          productService: 0,
        },
        dbQueries: {
          userDb: 0,
          orderDb: 0,
          productDb: 0,
        },
        callEvents: [],
        queryEvents: [],
      };
      this.traces.set(id, entry);
    }
    return entry;
  }

  public recordClientRequest(traceId: string) {
    const entry = this.getOrCreate(traceId);
    entry.clientRequests++;
  }

  public recordServiceCall(traceId: string, service: 'userService' | 'orderService' | 'productService', endpoint: string, params?: any) {
    const entry = this.getOrCreate(traceId);
    entry.serviceCalls[service]++;
    entry.callEvents.push({
      timestamp: Date.now(),
      service,
      endpoint,
      params,
    });
  }

  public recordDbQuery(traceId: string, db: 'userDb' | 'orderDb' | 'productDb', sql: string) {
    const entry = this.getOrCreate(traceId);
    entry.dbQueries[db]++;
    entry.queryEvents.push({
      timestamp: Date.now(),
      db,
      sql: sql.trim().replace(/\s+/g, ' '),
    });
  }

  public getMetrics(traceId: string): TraceMetrics | null {
    const entry = this.traces.get(traceId);
    if (!entry) return null;
    return {
      traceId: entry.traceId,
      clientRequests: entry.clientRequests,
      serviceCalls: { ...entry.serviceCalls },
      dbQueries: { ...entry.dbQueries },
      details: [
        ...entry.callEvents.map(e => `[SERVICE] ${e.service} -> ${e.endpoint}`),
        ...entry.queryEvents.map(e => `[DB] ${e.db} -> ${e.sql}`)
      ]
    };
  }

  public getFullTrace(traceId: string): TraceEntry | null {
    return this.traces.get(traceId) || null;
  }

  public clear() {
    this.traces.clear();
  }
}

export const traceTracker = new TraceTracker();
