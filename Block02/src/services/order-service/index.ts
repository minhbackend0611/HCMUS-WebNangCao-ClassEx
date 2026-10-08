import express from 'express';
import cors from 'cors';
import { initOrderDb, getOrdersByUserId, getOrderById } from './db.js';
import { traceTracker } from '../../shared/trace-tracker.js';

export const app = express();
app.use(cors());
app.use(express.json());

// Initialize SQLite DB
initOrderDb();

// Trace tracking middleware
app.use((req, res, next) => {
  const traceId = (req.headers['x-trace-id'] as string) || `tr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  res.setHeader('x-trace-id', traceId);
  (req as any).traceId = traceId;
  next();
});

app.get('/health', (req, res) => {
  res.json({ service: 'order-service', status: 'ok', port: 3002 });
});

app.get('/api/orders', (req, res) => {
  const traceId = (req as any).traceId;
  const userId = req.query.userId as string;
  traceTracker.recordServiceCall(traceId, 'orderService', `/api/orders?userId=${userId || 'all'}`);

  if (!userId) {
    res.status(400).json({ error: 'userId query parameter is required' });
    return;
  }

  const orders = getOrdersByUserId(userId, traceId);
  res.json(orders);
});

app.get('/api/orders/:id', (req, res) => {
  const traceId = (req as any).traceId;
  traceTracker.recordServiceCall(traceId, 'orderService', `/api/orders/${req.params.id}`);

  const order = getOrderById(req.params.id, traceId);
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  res.json(order);
});

export const PORT = 3002;

if (process.argv[1] && process.argv[1].includes('order-service')) {
  app.listen(PORT, () => {
    console.log(`[Order Service] Running on http://localhost:${PORT}`);
  });
}
