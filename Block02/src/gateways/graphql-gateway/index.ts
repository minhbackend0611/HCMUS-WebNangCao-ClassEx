import express from 'express';
import cors from 'cors';
import { graphql } from 'graphql';
import { schema } from './schema.js';
import { createProductLoader, fetchProductDirect } from './dataloader.js';
import { traceTracker } from '../../shared/trace-tracker.js';
import type { User, Order, Product } from '../../shared/types.js';

export const app = express();
app.use(cors());
app.use(express.json());

const USER_SERVICE_URL = 'http://localhost:3001';
const ORDER_SERVICE_URL = 'http://localhost:3002';

// Trace middleware
app.use((req, res, next) => {
  const traceId = (req.headers['x-trace-id'] as string) || `tr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  res.setHeader('x-trace-id', traceId);
  (req as any).traceId = traceId;
  next();
});

// Helper for downstream calls
async function fetchDownstream(url: string, traceId: string): Promise<any> {
  const headers = new Headers();
  headers.set('x-trace-id', traceId);
  const res = await fetch(url, { headers });
  if (!res.ok) return null;
  return await res.json();
}

app.post('/graphql', async (req, res) => {
  const traceId = (req as any).traceId;
  traceTracker.recordClientRequest(traceId);

  // Check DataLoader mode toggle
  const headerDataloader = req.headers['x-use-dataloader'];
  const queryDataloader = req.query.dataloader;
  const useDataLoader = headerDataloader === 'false' || queryDataloader === 'false' ? false : true;

  // Request-scoped DataLoader instance
  const productLoader = createProductLoader(traceId);

  const { query, variables } = req.body;

  if (!query) {
    res.status(400).json({ error: 'Query is required' });
    return;
  }

  const rootValue = {
    webDashboard: async ({ userId }: { userId: string }) => {
      // 1. Fetch User and Orders
      const [user, orders]: [User | null, Order[]] = await Promise.all([
        fetchDownstream(`${USER_SERVICE_URL}/api/users/${userId}`, traceId),
        fetchDownstream(`${ORDER_SERVICE_URL}/api/orders?userId=${userId}`, traceId).then((r) => r || []),
      ]);

      // 2. Resolve Products (Naive vs DataLoader)
      let enrichedOrders: any[] = [];

      if (useDataLoader) {
        // Optimized: DataLoader batches & deduplicates keys within this event loop tick
        enrichedOrders = await Promise.all(
          orders.map(async (order) => ({
            ...order,
            items: await Promise.all(
              order.items.map(async (item) => {
                const product = await productLoader.load(item.productId);
                return {
                  ...item,
                  product,
                };
              })
            ),
          }))
        );
      } else {
        // Naive: Sequential individual calls (1 call per item -> N+1 problem)
        for (const order of orders) {
          const items: any[] = [];
          for (const item of order.items) {
            const product = await fetchProductDirect(item.productId, traceId);
            items.push({
              ...item,
              product,
            });
          }
          enrichedOrders.push({
            ...order,
            items,
          });
        }
      }

      return {
        user,
        orders: enrichedOrders,
      };
    },

    mobileOrders: async ({ userId }: { userId: string }) => {
      // 1. Fetch Orders
      const orders: Order[] = (await fetchDownstream(`${ORDER_SERVICE_URL}/api/orders?userId=${userId}`, traceId)) || [];

      // 2. Resolve Mobile items
      const mobileList: any[] = [];

      if (useDataLoader) {
        // Optimized DataLoader
        const results = await Promise.all(
          orders.map(async (order) => {
            const firstItem = order.items[0];
            let prod: Product | null = null;
            if (firstItem) {
              prod = await productLoader.load(firstItem.productId);
            }
            return {
              orderId: order.id,
              status: order.status,
              productName: prod ? prod.name : null,
              thumbnailUrl: prod ? prod.thumbnailUrl : null,
            };
          })
        );
        return results;
      } else {
        // Naive mode: Loop and call product service one by one
        for (const order of orders) {
          const firstItem = order.items[0];
          let prod: Product | null = null;
          if (firstItem) {
            prod = await fetchProductDirect(firstItem.productId, traceId);
          }
          mobileList.push({
            orderId: order.id,
            status: order.status,
            productName: prod ? prod.name : null,
            thumbnailUrl: prod ? prod.thumbnailUrl : null,
          });
        }
        return mobileList;
      }
    },
  };

  const executionResult = await graphql({
    schema,
    source: query,
    rootValue,
    contextValue: { traceId, useDataLoader, productLoader },
    variableValues: variables,
  });

  const metrics = traceTracker.getMetrics(traceId);
  if (metrics) {
    res.setHeader('X-Trace-Metrics', JSON.stringify(metrics));
  }

  res.json(executionResult);
});

// Trace inspect endpoint
app.get('/api/metrics/trace/:traceId', (req, res) => {
  const metrics = traceTracker.getFullTrace(req.params.traceId);
  if (!metrics) {
    res.status(404).json({ error: 'Trace not found' });
    return;
  }
  res.json(metrics);
});

export const PORT = 4002;

if (process.argv[1] && process.argv[1].includes('graphql-gateway')) {
  app.listen(PORT, () => {
    console.log(`[GraphQL Gateway] Running on http://localhost:${PORT}`);
  });
}
