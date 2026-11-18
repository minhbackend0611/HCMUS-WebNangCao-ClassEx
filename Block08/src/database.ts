import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { VideoRecord, JobRecord, SummaryRecord, ProcessingAttemptRecord, JobStatus, AttemptStatus } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_DIR = path.resolve(__dirname, '../data');

if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const DB_PATH = path.join(DB_DIR, 'summarizer.db');
export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA journal_mode = WAL;');

export function initDatabase() {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS videos (
      video_id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      title TEXT,
      has_caption INTEGER DEFAULT 1,
      current_summary_version INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS jobs (
      job_id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('QUEUED', 'DONE', 'DEAD_LETTERED')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (video_id) REFERENCES videos(video_id)
    );

    CREATE TABLE IF NOT EXISTS summaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL UNIQUE,
      video_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      summary_text TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (job_id) REFERENCES jobs(job_id)
    );

    CREATE TABLE IF NOT EXISTS processing_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      attempt_number INTEGER NOT NULL,
      worker_id TEXT NOT NULL,
      redelivered INTEGER DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('RUNNING', 'SUCCEEDED', 'TRANSIENT_ERROR', 'PERMANENT_ERROR', 'DUPLICATE', 'CRASHED')),
      error_type TEXT,
      started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      finished_at DATETIME,
      FOREIGN KEY (job_id) REFERENCES jobs(job_id)
    );
  `);
}

export function resetDatabase() {
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('DELETE FROM processing_attempts;');
  db.exec('DELETE FROM summaries;');
  db.exec('DELETE FROM jobs;');
  db.exec('DELETE FROM videos;');
  db.exec('DELETE FROM sqlite_sequence;');
  db.exec('PRAGMA foreign_keys = ON;');
}

export function getNextVideoVersion(videoId: string): number {
  const stmt = db.prepare('SELECT MAX(version) as max_v FROM jobs WHERE video_id = ?');
  const res = stmt.get(videoId) as { max_v: number | null } | undefined;
  return (res?.max_v || 0) + 1;
}

export function createOrGetVideo(videoId: string, url: string, title?: string, hasCaption: number = 1): VideoRecord {
  const existing = db.prepare('SELECT * FROM videos WHERE video_id = ?').get(videoId) as VideoRecord | undefined;
  if (existing) {
    if (title && !existing.title) {
      db.prepare('UPDATE videos SET title = ? WHERE video_id = ?').run(title, videoId);
    }
    return db.prepare('SELECT * FROM videos WHERE video_id = ?').get(videoId) as unknown as VideoRecord;
  }
  db.prepare('INSERT INTO videos (video_id, url, title, has_caption) VALUES (?, ?, ?, ?)').run(videoId, url, title || `Video ${videoId}`, hasCaption);
  return db.prepare('SELECT * FROM videos WHERE video_id = ?').get(videoId) as unknown as VideoRecord;
}

export function createJob(jobId: string, videoId: string, version: number): JobRecord {
  db.prepare('INSERT INTO jobs (job_id, video_id, version, status) VALUES (?, ?, ?, ?)').run(jobId, videoId, version, 'QUEUED');
  return db.prepare('SELECT * FROM jobs WHERE job_id = ?').get(jobId) as unknown as JobRecord;
}

export function getJob(jobId: string): JobRecord | undefined {
  return db.prepare('SELECT * FROM jobs WHERE job_id = ?').get(jobId) as unknown as JobRecord | undefined;
}

export function updateJobStatus(jobId: string, status: JobStatus) {
  db.prepare("UPDATE jobs SET status = ?, updated_at = datetime('now') WHERE job_id = ?").run(status, jobId);
}

export function saveSummary(jobId: string, videoId: string, version: number, summaryText: string): SummaryRecord {
  // Save summary (UNIQUE(job_id) enforced by schema)
  db.prepare('INSERT INTO summaries (job_id, video_id, version, summary_text) VALUES (?, ?, ?, ?)').run(jobId, videoId, version, summaryText);
  
  // Rule 8 & F7: Only update video's current_summary_version if version > existing current_summary_version
  const video = db.prepare('SELECT current_summary_version FROM videos WHERE video_id = ?').get(videoId) as { current_summary_version: number } | undefined;
  if (video && version >= video.current_summary_version) {
    db.prepare('UPDATE videos SET current_summary_version = ? WHERE video_id = ?').run(version, videoId);
  }

  return db.prepare('SELECT * FROM summaries WHERE job_id = ?').get(jobId) as unknown as SummaryRecord;
}

export function getSummaryByJobId(jobId: string): SummaryRecord | undefined {
  return db.prepare('SELECT * FROM summaries WHERE job_id = ?').get(jobId) as SummaryRecord | undefined;
}

export function getCurrentVideoSummary(videoId: string): { video: VideoRecord; summary?: SummaryRecord } | undefined {
  const video = db.prepare('SELECT * FROM videos WHERE video_id = ?').get(videoId) as VideoRecord | undefined;
  if (!video) return undefined;

  // Bản có version lớn nhất đã DONE
  const summary = db.prepare(`
    SELECT s.* FROM summaries s
    JOIN jobs j ON s.job_id = j.job_id
    WHERE s.video_id = ? AND j.status = 'DONE'
    ORDER BY s.version DESC
    LIMIT 1
  `).get(videoId) as SummaryRecord | undefined;

  return { video, summary };
}

export function countAttemptsForJob(jobId: string): number {
  const res = db.prepare('SELECT COUNT(*) as cnt FROM processing_attempts WHERE job_id = ?').get(jobId) as { cnt: number };
  return res.cnt;
}

export function getAttemptsByJobId(jobId: string): ProcessingAttemptRecord[] {
  return db.prepare('SELECT * FROM processing_attempts WHERE job_id = ? ORDER BY id ASC').all(jobId) as unknown as ProcessingAttemptRecord[];
}

export function recordAttemptStart(jobId: string, messageId: string, attemptNumber: number, workerId: string, redelivered: boolean): number {
  const info = db.prepare(`
    INSERT INTO processing_attempts (job_id, message_id, attempt_number, worker_id, redelivered, status)
    VALUES (?, ?, ?, ?, ?, 'RUNNING')
  `).run(jobId, messageId, attemptNumber, workerId, redelivered ? 1 : 0);
  return Number(info.lastInsertRowid);
}

export function updateAttemptFinish(attemptId: number, status: AttemptStatus, errorType?: string | null) {
  db.prepare(`
    UPDATE processing_attempts 
    SET status = ?, error_type = ?, finished_at = datetime('now')
    WHERE id = ?
  `).run(status, errorType || null, attemptId);
}

// Queries for Realtime Dashboard
export function getAllVideos(): VideoRecord[] {
  return db.prepare('SELECT * FROM videos ORDER BY created_at DESC').all() as unknown as VideoRecord[];
}

export function getAllJobs(): JobRecord[] {
  return db.prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT 50').all() as unknown as JobRecord[];
}

export function getAllSummaries(): SummaryRecord[] {
  return db.prepare('SELECT * FROM summaries ORDER BY created_at DESC LIMIT 50').all() as unknown as SummaryRecord[];
}

export function getAllAttempts(): ProcessingAttemptRecord[] {
  return db.prepare('SELECT * FROM processing_attempts ORDER BY id DESC LIMIT 50').all() as unknown as ProcessingAttemptRecord[];
}

// Auto init on import
initDatabase();
