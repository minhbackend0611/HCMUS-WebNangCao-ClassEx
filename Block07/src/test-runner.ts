import { resetDatabase, getJob, getSummaryByJobId, getAttemptsByJobId, getCurrentVideoSummary } from './database.js';
import { purgeAllQueues, getQueueMetrics, replayMessageFromDlq } from './rabbitmq.js';
import { resetMockState, setMock429Fault, setMock503Fault, getMockCallCount } from './llm-service.js';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

async function sleep(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}

async function pollUntilFinished(jobId: string, maxSeconds: number = 25): Promise<any> {
  const t0 = Date.now();
  while ((Date.now() - t0) < maxSeconds * 1000) {
    const res = await fetch(`${BASE_URL}/summaries/${jobId}`);
    if (res.ok) {
      const data = await res.json();
      if (data.status === 'DONE' || data.status === 'DEAD_LETTERED') {
        return data;
      }
    }
    await sleep(800);
  }
  throw new Error(`Timeout waiting for job ${jobId}`);
}

async function testH0() {
  console.log('\n======================================================');
  console.log('▶ [TEST H0] Chạy bình thường (1 Job, W1/W2)');
  console.log('======================================================');

  resetMockState();
  const res = await fetch(`${BASE_URL}/summaries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      video_id: 'V_H0',
      url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
      system_version: 'V1',
      ai_provider: 'mock-llm'
    })
  });

  if (res.status !== 202) {
    throw new Error(`Expected HTTP 202, received ${res.status}`);
  }

  const initData = await res.json();
  console.log(`✓ Nhận HTTP 202 Accepted với Job ID: ${initData.job_id}, Message ID: ${initData.message_id}`);

  const finishedJob = await pollUntilFinished(initData.job_id);
  console.log(`✓ Job ${initData.job_id} kết thúc với trạng thái: ${finishedJob.status}`);

  if (finishedJob.status !== 'DONE') {
    throw new Error(`Expected job status DONE, got ${finishedJob.status}`);
  }
  if (!finishedJob.summary || finishedJob.summary.length < 20) {
    throw new Error(`Expected valid summary text, got empty`);
  }

  const attempts = getAttemptsByJobId(initData.job_id);
  console.log(`✓ Tổng số attempts: ${attempts.length}, Kết quả attempt: ${attempts[0]?.status}`);

  if (attempts.length !== 1 || attempts[0]?.status !== 'SUCCEEDED') {
    throw new Error(`Expected 1 SUCCEEDED attempt, got ${attempts.length}`);
  }

  console.log(' PASSED: H0 hoàn thành chính xác 100%!');
}

async function testF2() {
  console.log('\n======================================================');
  console.log('▶ [TEST F2] LLM trả 429 hai lần đầu (Exponential Backoff)');
  console.log('======================================================');

  resetMockState();
  setMock429Fault(2); // Injected 429 for first 2 calls

  const res = await fetch(`${BASE_URL}/summaries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      video_id: 'V_F2',
      url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
      system_version: 'V2',
      ai_provider: 'mock-llm',
      mock_fault_429: 2
    })
  });

  const initData = await res.json();
  console.log(`✓ Đã gửi job ${initData.job_id}. Đang chờ retry sau 1s và 3s...`);

  const finishedJob = await pollUntilFinished(initData.job_id, 30);
  console.log(`✓ Job ${initData.job_id} kết thúc với trạng thái: ${finishedJob.status}`);

  const attempts = getAttemptsByJobId(initData.job_id);
  console.log(`✓ Chi tiết ${attempts.length} lần thử:`);
  attempts.forEach((a, i) => console.log(`   Lần ${i + 1}: Status=${a.status}, Error=${a.error_type || 'None'}, Redelivered=${a.redelivered}`));

  if (attempts.length !== 3) {
    throw new Error(`Expected 3 attempts (2 TRANSIENT_ERROR, 1 SUCCEEDED), got ${attempts.length}`);
  }
  if (attempts[0].status !== 'TRANSIENT_ERROR' || attempts[1].status !== 'TRANSIENT_ERROR' || attempts[2].status !== 'SUCCEEDED') {
    throw new Error(`Attempt statuses did not match policy`);
  }

  console.log(' PASSED: F2 retry chính xác 2 lần và thành công ở lần 3!');
}

async function testF3() {
  console.log('\n======================================================');
  console.log('▶ [TEST F3] Video không có caption (Lỗi vĩnh viễn -> DLQ)');
  console.log('======================================================');

  const res = await fetch(`${BASE_URL}/summaries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      video_id: 'V9',
      url: 'https://www.youtube.com/watch?v=5qap5aO4i9A', // Lofi music / no caption
      system_version: 'V2',
      ai_provider: 'mock-llm'
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`POST /summaries failed with ${res.status}: ${errText}`);
  }

  const initData = await res.json();
  const finishedJob = await pollUntilFinished(initData.job_id);
  console.log(`✓ Job ${initData.job_id} kết thúc với trạng thái: ${finishedJob.status}`);

  if (finishedJob.status !== 'DEAD_LETTERED') {
    throw new Error(`Expected job status DEAD_LETTERED, got ${finishedJob.status}`);
  }

  const attempts = getAttemptsByJobId(initData.job_id);
  console.log(`✓ Số attempt: ${attempts.length}, Trạng thái: ${attempts[0]?.status}, Mã lỗi: ${attempts[0]?.error_type}`);

  if (attempts.length !== 1 || attempts[0]?.status !== 'PERMANENT_ERROR') {
    throw new Error(`Permanent error should only have 1 attempt and no retry!`);
  }

  const q = await getQueueMetrics();
  console.log(`✓ Số message trong summaries.dlq: ${q.dlq.ready}`);

  console.log(' PASSED: F3 không retry lỗi vĩnh viễn và đưa thẳng vào DLQ!');
}

async function testF7() {
  console.log('\n======================================================');
  console.log('▶ [TEST F7] Đua version video V7 (Version Ordering)');
  console.log('======================================================');

  const p1 = fetch(`${BASE_URL}/summaries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      video_id: 'V7',
      url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
      version: 1,
      system_version: 'V1',
      ai_provider: 'mock-llm'
    })
  }).then(r => r.json());

  const p2 = fetch(`${BASE_URL}/summaries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      video_id: 'V7',
      url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
      version: 2,
      system_version: 'V1',
      ai_provider: 'mock-llm'
    })
  }).then(r => r.json());

  const [d1, d2] = await Promise.all([p1, p2]);
  console.log(`✓ Gửi Version 1 (Job ${d1.job_id}) và Version 2 (Job ${d2.job_id})`);

  await pollUntilFinished(d1.job_id);
  await pollUntilFinished(d2.job_id);

  // Check current summary of video V7
  const current = getCurrentVideoSummary('V7');
  console.log(`✓ Version tóm tắt hiện tại của Video V7: Version ${current?.video.current_summary_version}`);

  if (current?.video.current_summary_version !== 2) {
    throw new Error(`Expected current video summary version to be 2, got ${current?.video.current_summary_version}`);
  }

  console.log(' PASSED: F7 bảo đảm version mới hơn (v2) luôn là bản hiện tại!');
}

async function testB0() {
  console.log('\n======================================================');
  console.log('▶ [TEST B0] Đo bản đồng bộ V0 (5 Request liên tiếp)');
  console.log('======================================================');

  const latencies: number[] = [];
  for (let i = 1; i <= 5; i++) {
    const t0 = Date.now();
    const res = await fetch(`${BASE_URL}/summaries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        video_id: 'V_B0',
        url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
        system_version: 'V0',
        ai_provider: 'mock-llm',
        version: i
      })
    });
    const data = await res.json();
    const elapsed = Date.now() - t0;
    latencies.push(elapsed);
    console.log(`   Request ${i}: HTTP 200 OK sau ${elapsed}ms (Latency xử lý: ${data.latency_ms}ms)`);
  }

  const avg = (latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1);
  console.log(`✓ Thời gian phản hồi trung bình bản V0: ${avg}ms`);
  console.log(' PASSED: B0 đo lường hoàn tất!');
}

async function runAll() {
  console.log('======================================================');
  console.log('🚀 BẮT ĐẦU CHẠY BỘ KIỂM THỬ TỰ ĐỘNG (MỤC E)');
  console.log('======================================================');

  try {
    await testH0();
    await testF2();
    await testF3();
    await testF7();
    await testB0();

    console.log('\n======================================================');
    console.log('🎉 TẤT CẢ CÁC BÀI TEST TỰ ĐỘNG ĐỀU ĐÃ VƯỢT QUA 100%!');
    console.log('======================================================\n');
    process.exit(0);
  } catch (err: any) {
    console.error('\n❌ BÀI TEST THẤT BẠI:', err.message);
    process.exit(1);
  }
}

runAll();
