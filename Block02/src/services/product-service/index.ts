import express from 'express';
import cors from 'cors';
import { initProductDb, getProductById, getProductsByIds, getAllProducts } from './db.js';
import { traceTracker } from '../../shared/trace-tracker.js';

export const app = express();
app.use(cors());
app.use(express.json());

// Initialize SQLite DB
initProductDb();

// Runtime fault injection state
export const faultConfig = {
  mode: 'normal' as 'normal' | 'delay' | 'error',
  delayMs: 2000,
};

// Trace tracking middleware
app.use((req, res, next) => {
  const traceId = (req.headers['x-trace-id'] as string) || `tr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  res.setHeader('x-trace-id', traceId);
  (req as any).traceId = traceId;
  next();
});

// Fault injection interceptor middleware
app.use(async (req, res, next) => {
  // Allow health check and fault-config endpoints to bypass
  if (req.path === '/health' || req.path === '/api/fault-config') {
    return next();
  }

  // Check override from headers or query
  const queryDelay = req.query.delay ? Number(req.query.delay) : null;
  const queryFail = req.query.fail === 'true';
  const headerFault = req.headers['x-fault-mode'] as string;

  const isError = queryFail || headerFault === 'error' || faultConfig.mode === 'error';
  const delayTime = queryDelay ?? (headerFault === 'delay' || faultConfig.mode === 'delay' ? faultConfig.delayMs : 0);

  if (delayTime > 0) {
    await new Promise((resolve) => setTimeout(resolve, delayTime));
  }

  if (isError) {
    res.status(503).json({
      error: 'Product Service Unavailable (Simulated Fault)',
      code: 'SERVICE_UNAVAILABLE',
    });
    return;
  }

  next();
});

app.get('/health', (req, res) => {
  res.json({ service: 'product-service', status: 'ok', port: 3003, faultConfig });
});

app.get('/api/fault-config', (req, res) => {
  res.json(faultConfig);
});

app.post('/api/fault-config', (req, res) => {
  const { mode, delayMs } = req.body;
  if (mode && ['normal', 'delay', 'error'].includes(mode)) {
    faultConfig.mode = mode;
  }
  if (typeof delayMs === 'number') {
    faultConfig.delayMs = delayMs;
  }
  res.json({ message: 'Fault configuration updated', faultConfig });
});

app.get('/api/products/:id', (req, res) => {
  const traceId = (req as any).traceId;
  traceTracker.recordServiceCall(traceId, 'productService', `/api/products/${req.params.id}`);

  const product = getProductById(req.params.id, traceId);
  if (!product) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  res.json(product);
});

app.post('/api/products/batch', (req, res) => {
  const traceId = (req as any).traceId;
  const ids: string[] = req.body.ids || [];
  traceTracker.recordServiceCall(traceId, 'productService', '/api/products/batch', { idsCount: ids.length });

  const products = getProductsByIds(ids, traceId);
  res.json({ products });
});

app.get('/api/products', (req, res) => {
  const traceId = (req as any).traceId;
  traceTracker.recordServiceCall(traceId, 'productService', '/api/products');

  const products = getAllProducts(traceId);
  res.json(products);
});

export const PORT = 3003;

if (process.argv[1] && process.argv[1].includes('product-service')) {
  app.listen(PORT, () => {
    console.log(`[Product Service] Running on http://localhost:${PORT}`);
  });
}
