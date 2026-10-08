import express from 'express';
import cors from 'cors';
import { initUserDb, getUserById, getAllUsers } from './db.js';
import { traceTracker } from '../../shared/trace-tracker.js';

export const app = express();
app.use(cors());
app.use(express.json());

// Initialize SQLite DB
initUserDb();

// Trace tracking middleware
app.use((req, res, next) => {
  const traceId = (req.headers['x-trace-id'] as string) || `tr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  res.setHeader('x-trace-id', traceId);
  (req as any).traceId = traceId;
  next();
});

app.get('/health', (req, res) => {
  res.json({ service: 'user-service', status: 'ok', port: 3001 });
});

app.get('/api/users/:id', (req, res) => {
  const traceId = (req as any).traceId;
  traceTracker.recordServiceCall(traceId, 'userService', `/api/users/${req.params.id}`);
  
  const user = getUserById(req.params.id, traceId);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json(user);
});

app.get('/api/users', (req, res) => {
  const traceId = (req as any).traceId;
  traceTracker.recordServiceCall(traceId, 'userService', '/api/users');
  
  const users = getAllUsers(traceId);
  res.json(users);
});

export const PORT = 3001;

if (process.argv[1] && process.argv[1].includes('user-service')) {
  app.listen(PORT, () => {
    console.log(`[User Service] Running on http://localhost:${PORT}`);
  });
}
