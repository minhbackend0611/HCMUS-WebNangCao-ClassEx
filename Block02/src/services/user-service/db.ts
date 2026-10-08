import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SqliteDbWrapper } from '../../shared/db-helper.js';
import { USERS } from '../../shared/mock-data.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.resolve(__dirname, '../../../data/user.db');

export const userDb = new SqliteDbWrapper(dbPath, 'userDb');

export function initUserDb() {
  userDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      avatarUrl TEXT NOT NULL
    );
  `);

  const countRow = userDb.prepare('SELECT count(*) as cnt FROM users').get() as { cnt: number };
  if (countRow.cnt === 0) {
    const insert = userDb.prepare('INSERT INTO users (id, name, email, avatarUrl) VALUES (?, ?, ?, ?)');
    for (const u of USERS) {
      insert.run(u.id, u.name, u.email, u.avatarUrl);
    }
  }
}

export function getUserById(id: string, traceId?: string) {
  const stmt = userDb.prepare('SELECT * FROM users WHERE id = ?', traceId);
  return stmt.get(id);
}

export function getAllUsers(traceId?: string) {
  const stmt = userDb.prepare('SELECT * FROM users', traceId);
  return stmt.all();
}
