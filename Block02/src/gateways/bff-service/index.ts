import express from 'express';
import cors from 'cors';
import { traceTracker } from '../../shared/trace-tracker.js';
import type { User, Order, Product, WebDashboardResponse, MobileOrderItemResponse } from '../../shared/types.js';

export const app = express();
app.use(cors());
app.use(express.json());

const USER_SERVICE_URL = 'http://localhost:3001';
const ORDER_SERVICE_URL = 'http://localhost:3002';
const PRODUCT_SERVICE_URL = 'http://localhost:3003';

// Trace middleware
app.use((req, res, next) => {
  const traceId = (req.headers['x-trace-id'] as string) || `tr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  res.setHeader('x-trace-id', traceId);
  (req as any).traceId = traceId;
  next();
});

// Helper for HTTP requests propagating trace header
async function fetchWithTrace(url: string, traceId: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers || {});
  headers.set('x-trace-id', traceId);
  return fetch(url, { ...options, headers });
}

// 1. Web Dashboard BFF Endpoint
app.get('/api/bff/web/dashboard', async (req, res) => {
  const traceId = (req as any).traceId;
  traceTracker.recordClientRequest(traceId);

  const userId = (req.query.userId as string) || 'usr_1';

  try {
    // Parallel fetching of User and Orders
    const [userRes, ordersRes] = await Promise.all([
      fetchWithTrace(`${USER_SERVICE_URL}/api/users/${userId}`, traceId),
      fetchWithTrace(`${ORDER_SERVICE_URL}/api/orders?userId=${userId}`, traceId),
    ]);

    const user: User | null = userRes.ok ? await userRes.json() : null;
    const orders: Order[] = ordersRes.ok ? await ordersRes.json() : [];

    // Collect unique product IDs across all order items
    const productIdsSet = new Set<string>();
    for (const order of orders) {
      for (const item of order.items) {
        productIdsSet.add(item.productId);
      }
    }
    const productIds = Array.from(productIdsSet);

    // Call Product Service via single Batch request
    let productMap = new Map<string, Product>();
    let productError: string | null = null;

    if (productIds.length > 0) {
      try {
        const prodRes = await fetchWithTrace(`${PRODUCT_SERVICE_URL}/api/products/batch`, traceId, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: productIds }),
        });

        if (prodRes.ok) {
          const data = await prodRes.json();
          for (const p of data.products) {
            productMap.set(p.id, p);
          }
        } else {
          productError = `Product Service returned status ${prodRes.status}`;
        }
      } catch (err: any) {
        productError = err.message || 'Product Service unreachable';
      }
    }

    // Enrich orders
    const enrichedOrders = orders.map((order) => ({
      id: order.id,
      userId: order.userId,
      status: order.status,
      totalAmount: order.totalAmount,
      createdAt: order.createdAt,
      items: order.items.map((item) => {
        const product = productMap.get(item.productId) || null;
        return {
          productId: item.productId,
          quantity: item.quantity,
          price: item.price,
          product,
          ...(productError ? { productError } : {}),
        };
      }),
    }));

    const responseData: WebDashboardResponse = {
      user,
      orders: enrichedOrders,
      ...(productError ? { errors: [{ target: 'product', message: productError }] } : {}),
    };

    // Attach trace metrics in response header
    const metrics = traceTracker.getMetrics(traceId);
    if (metrics) {
      res.setHeader('X-Trace-Metrics', JSON.stringify(metrics));
    }

    res.json(responseData);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// 2. Mobile App BFF Endpoint (Lean 4 fields: orderId, status, productName, thumbnailUrl)
app.get('/api/bff/mobile/orders', async (req, res) => {
  const traceId = (req as any).traceId;
  traceTracker.recordClientRequest(traceId);

  const userId = (req.query.userId as string) || 'usr_1';

  try {
    // Mobile only needs Order Service and Product Service
    const ordersRes = await fetchWithTrace(`${ORDER_SERVICE_URL}/api/orders?userId=${userId}`, traceId);
    const orders: Order[] = ordersRes.ok ? await ordersRes.json() : [];

    // Collect product IDs
    const productIdsSet = new Set<string>();
    for (const order of orders) {
      for (const item of order.items) {
        productIdsSet.add(item.productId);
      }
    }
    const productIds = Array.from(productIdsSet);

    let productMap = new Map<string, Product>();
    let productError: string | null = null;

    if (productIds.length > 0) {
      try {
        const prodRes = await fetchWithTrace(`${PRODUCT_SERVICE_URL}/api/products/batch`, traceId, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: productIds }),
        });

        if (prodRes.ok) {
          const data = await prodRes.json();
          for (const p of data.products) {
            productMap.set(p.id, p);
          }
        } else {
          productError = `Product Service status ${prodRes.status}`;
        }
      } catch (err: any) {
        productError = err.message || 'Product Service unreachable';
      }
    }

    // Shape response strictly for mobile: orderId, status, productName, thumbnailUrl
    const mobileOrders: MobileOrderItemResponse[] = orders.map((order) => {
      const firstItem = order.items[0];
      const prod = firstItem ? productMap.get(firstItem.productId) : null;

      return {
        orderId: order.id,
        status: order.status,
        productName: prod ? prod.name : null,
        thumbnailUrl: prod ? prod.thumbnailUrl : null,
        ...(productError ? { error: productError } : {}),
      };
    });

    const metrics = traceTracker.getMetrics(traceId);
    if (metrics) {
      res.setHeader('X-Trace-Metrics', JSON.stringify(metrics));
    }

    res.json(mobileOrders);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Metrics inspect API
app.get('/api/metrics/trace/:traceId', (req, res) => {
  const metrics = traceTracker.getFullTrace(req.params.traceId);
  if (!metrics) {
    res.status(404).json({ error: 'Trace not found' });
    return;
  }
  res.json(metrics);
});

app.post('/api/metrics/clear', (req, res) => {
  traceTracker.clear();
  res.json({ message: 'Metrics cleared' });
});

export const PORT = 4001;

if (process.argv[1] && process.argv[1].includes('bff-service')) {
  app.listen(PORT, () => {
    console.log(`[BFF Service] Running on http://localhost:${PORT}`);
  });
}
