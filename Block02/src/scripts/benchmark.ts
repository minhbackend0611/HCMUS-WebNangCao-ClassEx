import { traceTracker } from '../shared/trace-tracker.js';

console.log('═══════════════════════════════════════════════════════════════');
console.log('  BLOCK 02 BENCHMARK RUNNER (5 CYCLES: COLD & WARM RUNS)        ');
console.log('═══════════════════════════════════════════════════════════════\n');

const USER_URL = 'http://localhost:3001';
const ORDER_URL = 'http://localhost:3002';
const PRODUCT_URL = 'http://localhost:3003';
const BFF_URL = 'http://localhost:4001';
const GRAPHQL_URL = 'http://localhost:4002';

async function fetchTraceMetrics(traceId: string) {
  try {
    const res = await fetch(`${BFF_URL}/api/metrics/trace/${traceId}`);
    if (res.ok) return await res.json();
  } catch (e) {}
  return null;
}

// 1. Baseline Run
async function runBaseline(userId: string) {
  const traceId = `bm_base_${Date.now()}_${Math.random()}`;
  const start = performance.now();
  let totalBytes = 0;

  const uRes = await fetch(`${USER_URL}/api/users/${userId}`, { headers: { 'x-trace-id': traceId } });
  totalBytes += new Blob([await uRes.text()]).size;

  const oRes = await fetch(`${ORDER_URL}/api/orders?userId=${userId}`, { headers: { 'x-trace-id': traceId } });
  const oText = await oRes.text();
  totalBytes += new Blob([oText]).size;
  const orders = JSON.parse(oText);

  // In baseline, client loops through unique product IDs
  const pIds = new Set<string>();
  for (const o of orders) {
    for (const item of o.items) {
      pIds.add(item.productId);
    }
  }

  for (const pId of pIds) {
    const pRes = await fetch(`${PRODUCT_URL}/api/products/${pId}`, { headers: { 'x-trace-id': traceId } });
    totalBytes += new Blob([await pRes.text()]).size;
  }

  const duration = performance.now() - start;
  const metrics = await fetchTraceMetrics(traceId);
  return { duration, totalBytes, clientRequests: 2 + pIds.size, metrics };
}

// 2. BFF Run
async function runBff(userId: string) {
  const traceId = `bm_bff_${Date.now()}_${Math.random()}`;
  const start = performance.now();

  const res = await fetch(`${BFF_URL}/api/bff/web/dashboard?userId=${userId}`, { headers: { 'x-trace-id': traceId } });
  const text = await res.text();
  const duration = performance.now() - start;
  const totalBytes = new Blob([text]).size;
  const metrics = await fetchTraceMetrics(traceId);
  return { duration, totalBytes, clientRequests: 1, metrics };
}

// 3. GraphQL Run
async function runGraphQL(userId: string, useDataLoader: boolean) {
  const traceId = `bm_gql_${Date.now()}_${Math.random()}`;
  const start = performance.now();

  const query = `
    query {
      webDashboard(userId: "${userId}") {
        user { id name }
        orders {
          id status totalAmount
          items {
            productId
            product { id name price }
          }
        }
      }
    }
  `;

  const res = await fetch(`${GRAPHQL_URL}/graphql`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-trace-id': traceId,
      'x-use-dataloader': useDataLoader ? 'true' : 'false'
    },
    body: JSON.stringify({ query })
  });

  const text = await res.text();
  const duration = performance.now() - start;
  const totalBytes = new Blob([text]).size;
  const metrics = await fetchTraceMetrics(traceId);
  return { duration, totalBytes, clientRequests: 1, metrics };
}

async function benchmarkDataset(name: string, userId: string) {
  console.log(`\n▶▶▶ BENCHMARKING: ${name.toUpperCase()} (User ID: ${userId}) ◀◀◀`);

  const variants = [
    { name: 'Baseline (Client-side)', fn: () => runBaseline(userId) },
    { name: 'BFF Gateway (Batch)', fn: () => runBff(userId) },
    { name: 'GraphQL (Naive N+1)', fn: () => runGraphQL(userId, false) },
    { name: 'GraphQL (DataLoader)', fn: () => runGraphQL(userId, true) },
  ];

  const summaryRows: any[] = [];

  for (const v of variants) {
    const runs = [];
    for (let i = 1; i <= 5; i++) {
      const res = await v.fn();
      runs.push(res);
      await new Promise(r => setTimeout(r, 40));
    }

    const durations = runs.map(r => r.duration).sort((a, b) => a - b);
    const cold = runs[0].duration;
    const median = durations[2];
    const min = durations[0];
    const max = durations[4];

    const last = runs[4];
    const clientReq = last.clientRequests;
    const prodCalls = last.metrics?.serviceCalls.productService ?? '--';
    const totalDb = last.metrics 
      ? (last.metrics.dbQueries.userDb + last.metrics.dbQueries.orderDb + last.metrics.dbQueries.productDb) 
      : '--';
    const payloadKb = (last.totalBytes / 1024).toFixed(2);

    summaryRows.push({
      'Variant': v.name,
      'Cold (ms)': cold.toFixed(1),
      'Median (ms)': median.toFixed(1),
      'Range (ms)': `${min.toFixed(1)} - ${max.toFixed(1)}`,
      'Client Req': clientReq,
      'Product Calls': prodCalls,
      'Total DB': totalDb,
      'Payload (KB)': payloadKb
    });
  }

  console.table(summaryRows);
}

async function main() {
  await benchmarkDataset('Small Dataset (10 Orders, 3 Reused Products)', 'usr_1');
  await benchmarkDataset('Large Dataset (50 Orders, 8 Reused Products)', 'usr_2');
  console.log('\n✓ Benchmark completed successfully!');
}

main();
