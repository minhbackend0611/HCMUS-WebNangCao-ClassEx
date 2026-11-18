export type JobStatus = 'QUEUED' | 'DONE' | 'DEAD_LETTERED';

export type AttemptStatus = 'RUNNING' | 'SUCCEEDED' | 'TRANSIENT_ERROR' | 'PERMANENT_ERROR' | 'DUPLICATE' | 'CRASHED';

export interface VideoRecord {
  video_id: string;
  url: string;
  title: string | null;
  has_caption: number;
  current_summary_version: number;
  created_at: string;
}

export interface JobRecord {
  job_id: string;
  video_id: string;
  version: number;
  status: JobStatus;
  created_at: string;
  updated_at: string;
}

export interface SummaryRecord {
  id: number;
  job_id: string;
  video_id: string;
  version: number;
  summary_text: string;
  created_at: string;
}

export interface ProcessingAttemptRecord {
  id: number;
  job_id: string;
  message_id: string;
  attempt_number: number;
  worker_id: string;
  redelivered: number;
  status: AttemptStatus;
  error_type: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface SummarizeVideoMessage {
  message_id: string;
  job_id: string;
  video_id: string;
  version: number;
  correlation_id: string;
  created_at: string;
  url?: string;
  system_version?: string; // V0, V1, V2, V3
  ai_provider?: string;    // mock-llm, gemini, claude, chatgpt, openrouter
  ai_model?: string;       // specific model variant chosen by user
  api_key?: string;
  marker?: string;         // before_llm_call, after_llm_before_commit, after_commit_before_ack
  mock_fault_429?: number;
  mock_fault_503?: boolean;
}

export interface SystemStatus {
  api: 'ONLINE' | 'OFFLINE';
  w1: 'RUNNING' | 'STOPPED' | 'CRASHED';
  w2: 'RUNNING' | 'STOPPED' | 'CRASHED';
  broker: 'CONNECTED' | 'DISCONNECTED';
  mockLlmCalls: number;
  queues: {
    summaries: { ready: number; unacked: number };
    retry: { ready: number };
    dlq: { ready: number };
  };
}
