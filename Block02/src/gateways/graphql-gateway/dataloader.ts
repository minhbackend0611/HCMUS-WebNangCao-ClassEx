import DataLoader from 'dataloader';
import { traceTracker } from '../../shared/trace-tracker.js';
import type { Product } from '../../shared/types.js';

const PRODUCT_SERVICE_URL = 'http://localhost:3003';

export function createProductLoader(traceId: string) {
  return new DataLoader<string, Product | null>(
    async (productIds: readonly string[]) => {
      // 1. Deduplicate IDs
      const uniqueIds = Array.from(new Set(productIds));

      try {
        // 2. Batch request to Product Service in 1 single HTTP call
        const headers = new Headers({ 'Content-Type': 'application/json' });
        headers.set('x-trace-id', traceId);

        const res = await fetch(`${PRODUCT_SERVICE_URL}/api/products/batch`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ ids: uniqueIds }),
        });

        if (!res.ok) {
          throw new Error(`Product Service responded with status ${res.status}`);
        }

        const data = await res.json();
        const map = new Map<string, Product>();
        for (const p of data.products) {
          map.set(p.id, p);
        }

        // 3. Return products in the exact order of requested productIds
        return productIds.map((id) => map.get(id) || null);
      } catch (err) {
        // If Product Service fails, return null for all keys (graceful degradation)
        // DataLoader allows returning Error objects or null
        return productIds.map(() => null);
      }
    },
    {
      cache: true, // In-memory per-request deduplication/caching
    }
  );
}

// Naive direct fetch: 1 HTTP call per product (reproduces N+1 problem)
export async function fetchProductDirect(productId: string, traceId: string): Promise<Product | null> {
  try {
    const headers = new Headers();
    headers.set('x-trace-id', traceId);

    const res = await fetch(`${PRODUCT_SERVICE_URL}/api/products/${productId}`, { headers });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    return null;
  }
}
