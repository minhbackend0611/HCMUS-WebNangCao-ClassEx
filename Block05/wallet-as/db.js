import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import fs from 'node:fs';

const dbPath = path.resolve(process.cwd(), 'wallet-as/as.db');
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new Database(dbPath);

// Enable WAL mode for performance and concurrent reads
db.pragma('journal_mode = WAL');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clients (
      client_id TEXT PRIMARY KEY,
      client_secret_hash TEXT NOT NULL,
      redirect_uri TEXT,
      allowed_grants TEXT NOT NULL,
      allowed_scopes TEXT NOT NULL,
      confidential INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS consents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      client_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      granted_at TEXT NOT NULL,
      revoked_at TEXT,
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(client_id) REFERENCES clients(client_id)
    );

    CREATE TABLE IF NOT EXISTS auth_codes (
      code_hash TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      scope TEXT NOT NULL,
      code_challenge TEXT NOT NULL,
      code_challenge_method TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER,
      issued_family_id TEXT,
      FOREIGN KEY(client_id) REFERENCES clients(client_id),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS refresh_tokens (
      token_hash TEXT PRIMARY KEY,
      family_id TEXT NOT NULL,
      client_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      replaced_by TEXT,
      FOREIGN KEY(client_id) REFERENCES clients(client_id),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
  `);

  // Seed default users if empty
  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  if (userCount === 0) {
    const salt = bcrypt.genSaltSync(10);
    const aliceHash = bcrypt.hashSync('alice123', salt);
    const bobHash = bcrypt.hashSync('bob123', salt);

    const insertUser = db.prepare('INSERT INTO users (id, username, password_hash, name) VALUES (?, ?, ?, ?)');
    insertUser.run('u_alice', 'alice@wallet.example', aliceHash, 'Alice Nguyen');
    insertUser.run('u_bob', 'bob@wallet.example', bobHash, 'Bob Tran');
    console.log('🌱 Seeded users: u_alice (password: alice123), u_bob (password: bob123)');
  }

  // Seed default clients if empty
  const clientCount = db.prepare('SELECT COUNT(*) as count FROM clients').get().count;
  if (clientCount === 0) {
    const salt = bcrypt.genSaltSync(10);
    const taxiSecretHash = bcrypt.hashSync('taxi_super_secret_2026', salt);
    const m2mSecretHash = bcrypt.hashSync('taxi_m2m_secret_2026', salt);

    const insertClient = db.prepare(`
      INSERT INTO clients (client_id, client_secret_hash, redirect_uri, allowed_grants, allowed_scopes, confidential)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertClient.run(
      'taxi-web',
      taxiSecretHash,
      'http://localhost:4002/cb',
      JSON.stringify(['authorization_code', 'refresh_token']),
      JSON.stringify(['wallet:read', 'wallet:charge', 'offline_access']),
      1
    );

    insertClient.run(
      'taxi-m2m',
      m2mSecretHash,
      '',
      JSON.stringify(['client_credentials']),
      JSON.stringify(['rates:read']),
      1
    );

    console.log('🌱 Seeded clients: taxi-web (secret: taxi_super_secret_2026), taxi-m2m (secret: taxi_m2m_secret_2026)');
  }
}

export function resetDatabaseData() {
  const tx = db.transaction(() => {
    db.exec('DELETE FROM auth_codes');
    db.exec('DELETE FROM refresh_tokens');
    db.exec('DELETE FROM consents');
  });
  tx();
  console.log('🔄 Reset Wallet AS runtime state (auth_codes, refresh_tokens, consents cleared)');
}

initDatabase();
