import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { traceTracker } from './trace-tracker.js';

export class SqliteDbWrapper {
  public db: DatabaseSync;
  public dbName: 'userDb' | 'orderDb' | 'productDb';

  constructor(filePath: string, dbName: 'userDb' | 'orderDb' | 'productDb') {
    this.dbName = dbName;
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(filePath);
  }

  exec(sql: string, traceId?: string) {
    if (traceId) {
      traceTracker.recordDbQuery(traceId, this.dbName, sql);
    }
    return this.db.exec(sql);
  }

  prepare(sql: string, traceId?: string) {
    const stmt = this.db.prepare(sql);
    const dbName = this.dbName;
    return {
      all: (...params: any[]) => {
        if (traceId) {
          traceTracker.recordDbQuery(traceId, dbName, sql);
        }
        return stmt.all(...params);
      },
      get: (...params: any[]) => {
        if (traceId) {
          traceTracker.recordDbQuery(traceId, dbName, sql);
        }
        return stmt.get(...params);
      },
      run: (...params: any[]) => {
        if (traceId) {
          traceTracker.recordDbQuery(traceId, dbName, sql);
        }
        return stmt.run(...params);
      }
    };
  }

  close() {
    this.db.close();
  }
}
