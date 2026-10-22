import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { telemetry } from '../shared/telemetry.js';

const app = express();
const PORT = process.env.TAXI_APP_PORT || 4003;

app.use(cors());
app.use(express.json());
app.use(express.static(path.resolve(process.cwd(), 'taxi-app/public')));

// Webhook nhận log sự kiện từ các tiến trình khác (Wallet AS :4000, Wallet API :4001, Taxi Server :4002)
app.post('/api/telemetry', (req, res) => {
  telemetry.record(req.body, false); // false = không forward ngược lại tránh loop
  res.json({ ok: true });
});

app.post('/api/telemetry/clear', (req, res) => {
  telemetry.clear(false);
  res.json({ ok: true });
});

// Server-Sent Events (SSE) endpoint để truyền trực tiếp traffic log về Live Protocol Inspector trên Browser
app.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  // Gửi gói keep-alive đầu tiên
  res.write(': connected\n\n');

  // Gửi toàn bộ lịch sử sự kiện đã ghi nhận cho trình duyệt
  const recentEvents = telemetry.getRecent();
  for (const ev of recentEvents) {
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
  }

  const listener = (event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  const clearListener = () => {
    res.write(`data: ${JSON.stringify({ type: 'CLEAR' })}\n\n`);
  };

  telemetry.on('event', listener);
  telemetry.on('cleared', clearListener);

  req.on('close', () => {
    telemetry.off('event', listener);
    telemetry.off('cleared', clearListener);
  });
});

app.listen(PORT, () => {
  console.log(`🖥️ Taxi App Demo UI & Live Protocol Inspector running at http://localhost:${PORT}`);
});
