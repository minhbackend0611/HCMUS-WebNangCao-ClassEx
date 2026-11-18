export class TransientLLMError extends Error {
  code: string;
  statusCode: number;
  constructor(message: string, code: string = 'TRANSIENT_ERROR', statusCode: number = 503) {
    super(message);
    this.name = 'TransientLLMError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

// Global state for Mock-LLM faults and counters
interface MockState {
  globalCalls: number;
  callsByJob: Record<string, number>;
  fault429Count: number; // returns 429 for next N calls
  fault503Active: boolean; // returns 503 while true
}

export const mockState: MockState = {
  globalCalls: 0,
  callsByJob: {},
  fault429Count: 0,
  fault503Active: false
};

export function resetMockState() {
  mockState.globalCalls = 0;
  mockState.callsByJob = {};
  mockState.fault429Count = 0;
  mockState.fault503Active = false;
}

export function setMock429Fault(count: number = 2) {
  mockState.fault429Count = count;
}

export function setMock503Fault(active: boolean = true) {
  mockState.fault503Active = active;
}

export function getMockCallCount(jobId?: string): number {
  if (jobId) return mockState.callsByJob[jobId] || 0;
  return mockState.globalCalls;
}

async function callMockLLM(title: string, transcript: string, jobId: string, modelName?: string): Promise<string> {
  // Increment call counters
  mockState.globalCalls++;
  mockState.callsByJob[jobId] = (mockState.callsByJob[jobId] || 0) + 1;

  // Check injected 429 fault (Test Case F2)
  if (mockState.fault429Count > 0) {
    mockState.fault429Count--;
    throw new TransientLLMError(`LLM Provider 429: Too Many Requests (Rate limit exceeded)`, 'RATE_LIMIT_429', 429);
  }

  // Check injected 503 fault (Test Case F4)
  if (mockState.fault503Active) {
    throw new TransientLLMError(`LLM Provider 503: Service Unavailable (Server overloaded)`, 'LLM_SERVER_503', 503);
  }

  // Simulate artificial latency based on model variant
  const latency = modelName === 'mock-fast' ? 120 : modelName === 'mock-detailed' ? 800 : 500;
  await new Promise(r => setTimeout(r, latency));

  // Generate structured summary
  const snippet = transcript.slice(0, 500);
  const modelLabel = modelName || 'mock-standard';
  return `### Tóm tắt nội dung video: ${title}

**Điểm chính:**
- **Chủ đề chính:** Tổng quan về nội dung được trình bày trong bài giảng / video.
- **Chi tiết quan trọng:** ${snippet.slice(0, 200)}...
- **Kết luận:** Video cung cấp thông tin toàn diện và có giá trị tham khảo cao.

*(Bản tóm tắt tạo tự động bởi Mock-LLM Engine [Model: ${modelLabel}] - Lần gọi thứ ${mockState.callsByJob[jobId]} của job ${jobId})*`;
}

async function callGemini(title: string, transcript: string, apiKey: string, modelName?: string): Promise<string> {
  const model = modelName || 'gemini-1.5-flash';
  const prompt = `Bạn là trợ lý AI tóm tắt video. Hãy tóm tắt ngắn gọn, mạch lạc nội dung sau theo các gạch đầu dòng điểm chính bằng tiếng Việt.
Tiêu đề: ${title}
Nội dung:
${transcript.slice(0, 10000)}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }]
    })
  });

  if (res.status === 429) {
    throw new TransientLLMError('Gemini 429: Rate limit exceeded', 'RATE_LIMIT_429', 429);
  }
  if (res.status >= 500) {
    throw new TransientLLMError(`Gemini ${res.status}: Server error`, 'LLM_SERVER_503', res.status);
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText}`);
  }

  const data = await res.json() as any;
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned empty response');
  return text;
}

async function callClaude(title: string, transcript: string, apiKey: string, modelName?: string): Promise<string> {
  const model = modelName || 'claude-3-5-haiku-20241022';
  const prompt = `Tóm tắt nội dung video sau bằng tiếng Việt theo các ý chính:\nTiêu đề: ${title}\nNội dung: ${transcript.slice(0, 10000)}`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      messages: [{ role: 'user', content: prompt }]
    })
  });

  if (res.status === 429) {
    throw new TransientLLMError('Claude 429: Rate limit exceeded', 'RATE_LIMIT_429', 429);
  }
  if (res.status >= 500) {
    throw new TransientLLMError(`Claude ${res.status}: Server error`, 'LLM_SERVER_503', res.status);
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Claude API error (${res.status}): ${errText}`);
  }

  const data = await res.json() as any;
  return data?.content?.[0]?.text || 'Claude returned empty response';
}

async function callChatGPT(title: string, transcript: string, apiKey: string, modelName?: string): Promise<string> {
  const model = modelName || 'gpt-4o-mini';
  const prompt = `Tóm tắt nội dung video sau bằng tiếng Việt theo các ý chính:\nTiêu đề: ${title}\nNội dung: ${transcript.slice(0, 10000)}`;

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }]
    })
  });

  if (res.status === 429) {
    throw new TransientLLMError('ChatGPT 429: Rate limit exceeded', 'RATE_LIMIT_429', 429);
  }
  if (res.status >= 500) {
    throw new TransientLLMError(`ChatGPT ${res.status}: Server error`, 'LLM_SERVER_503', res.status);
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`ChatGPT API error (${res.status}): ${errText}`);
  }

  const data = await res.json() as any;
  return data?.choices?.[0]?.message?.content || 'ChatGPT returned empty response';
}

async function callOpenRouter(title: string, transcript: string, apiKey: string, modelName?: string): Promise<string> {
  const prompt = `Tóm tắt nội dung video sau bằng tiếng Việt theo các ý chính:\nTiêu đề: ${title}\nNội dung: ${transcript.slice(0, 10000)}`;
  const model = modelName || process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'http://localhost:3000',
      'X-Title': 'HCMUS Video Summarizer'
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }]
    })
  });

  if (res.status === 429) {
    throw new TransientLLMError('OpenRouter 429: Rate limit exceeded', 'RATE_LIMIT_429', 429);
  }
  if (res.status >= 500) {
    throw new TransientLLMError(`OpenRouter ${res.status}: Server error`, 'LLM_SERVER_503', res.status);
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenRouter API error (${res.status}): ${errText}`);
  }

  const data = await res.json() as any;
  return data?.choices?.[0]?.message?.content || 'OpenRouter returned empty response';
}

export async function generateSummary(
  title: string,
  transcript: string,
  provider: string = 'mock-llm',
  apiKey?: string,
  jobId: string = 'default',
  modelName?: string
): Promise<string> {
  const p = (provider || 'mock-llm').toLowerCase();

  if (p === 'gemini') {
    if (!apiKey) throw new Error('API key is required for Gemini');
    return callGemini(title, transcript, apiKey, modelName);
  }
  if (p === 'claude') {
    if (!apiKey) throw new Error('API key is required for Claude');
    return callClaude(title, transcript, apiKey, modelName);
  }
  if (p === 'chatgpt') {
    if (!apiKey) throw new Error('API key is required for ChatGPT');
    return callChatGPT(title, transcript, apiKey, modelName);
  }
  if (p === 'openrouter') {
    if (!apiKey) throw new Error('API key is required for OpenRouter');
    return callOpenRouter(title, transcript, apiKey, modelName);
  }

  // Default: Mock-LLM
  return callMockLLM(title, transcript, jobId, modelName);
}
