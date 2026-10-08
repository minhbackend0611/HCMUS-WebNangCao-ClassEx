console.log('═══════════════════════════════════════════════════════════════');
console.log('  BLOCK 02 AUTOMATED VERIFICATION SUITE: API COMPOSITION       ');
console.log('═══════════════════════════════════════════════════════════════\n');

let passCount = 0;
let failCount = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`  ✓ PASS: ${testName}`);
    passCount++;
  } else {
    console.error(`  ✗ FAIL: ${testName}`);
    if (detail) console.error(`    Details: ${detail}`);
    failCount++;
  }
}

async function run() {
  const USER_URL = 'http://localhost:3001';
  const ORDER_URL = 'http://localhost:3002';
  const PRODUCT_URL = 'http://localhost:3003';
  const BFF_URL = 'http://localhost:4001';
  const GRAPHQL_URL = 'http://localhost:4002';

  async function getTraceMetrics(traceId: string) {
    try {
      const res = await fetch(`${BFF_URL}/api/metrics/trace/${traceId}`);
      if (res.ok) return await res.json();
    } catch (e) {}
    return null;
  }

  // TEST 1: Service Health Checks
  console.log('--- Test Suite 1: Health Checks ---');
  try {
    const [u, o, p, b, g] = await Promise.all([
      fetch(`${USER_URL}/health`).then(r => r.json()),
      fetch(`${ORDER_URL}/health`).then(r => r.json()),
      fetch(`${PRODUCT_URL}/health`).then(r => r.json()),
      fetch(`${BFF_URL}/api/bff/web/dashboard?userId=usr_1`).then(r => r.status),
      fetch(`${GRAPHQL_URL}/graphql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: '{ __typename }' })
      }).then(r => r.json())
    ]);

    assert(u.status === 'ok', 'User Service healthy (Port 3001)');
    assert(o.status === 'ok', 'Order Service healthy (Port 3002)');
    assert(p.status === 'ok', 'Product Service healthy (Port 3003)');
    assert(b === 200, 'BFF Gateway operational (Port 4001)');
    assert(g.data?.__typename === 'Query', 'GraphQL Gateway operational (Port 4002)');
  } catch (err: any) {
    assert(false, 'Services health check', err.message);
  }

  // TEST 2: Data Consistency Across Variants (Web Dashboard)
  console.log('\n--- Test Suite 2: Data Parity Across Variants (usr_1) ---');
  try {
    // 1. BFF Web
    const bffRes = await fetch(`${BFF_URL}/api/bff/web/dashboard?userId=usr_1`);
    const bffData = await bffRes.json();

    // 2. GraphQL Web
    const gqlQuery = `
      query {
        webDashboard(userId: "usr_1") {
          user { id name email }
          orders {
            id status totalAmount
            items {
              productId quantity price
              product { id name price }
            }
          }
        }
      }
    `;
    const gqlRes = await fetch(`${GRAPHQL_URL}/graphql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: gqlQuery })
    });
    const gqlJson = await gqlRes.json();
    const gqlData = gqlJson.data.webDashboard;

    assert(bffData.user.id === 'usr_1', 'BFF returns correct user');
    assert(gqlData.user.id === 'usr_1', 'GraphQL returns correct user');
    assert(bffData.user.name === gqlData.user.name, 'User name matches between BFF and GraphQL');
    assert(bffData.orders.length === gqlData.orders.length, `Order count matches (${bffData.orders.length} orders)`);
    assert(bffData.orders[0].id === gqlData.orders[0].id, 'First order ID matches');
    assert(bffData.orders[0].totalAmount === gqlData.orders[0].totalAmount, 'First order totalAmount matches');
    assert(bffData.orders[0].items[0].product.name === gqlData.orders[0].items[0].product.name, 'Product details match');
  } catch (err: any) {
    assert(false, 'Data Parity Test', err.message);
  }

  // TEST 3: Mobile Payload Validation (Lean 4 fields)
  console.log('\n--- Test Suite 3: Mobile Payload Validation (Lean 4 Fields) ---');
  try {
    // BFF Mobile
    const bffMobRes = await fetch(`${BFF_URL}/api/bff/mobile/orders?userId=usr_1`);
    const bffMobData = await bffMobRes.json();
    const bffFirst = bffMobData[0];
    const bffKeys = Object.keys(bffFirst);

    assert(bffKeys.includes('orderId'), 'BFF mobile has orderId');
    assert(bffKeys.includes('status'), 'BFF mobile has status');
    assert(bffKeys.includes('productName'), 'BFF mobile has productName');
    assert(bffKeys.includes('thumbnailUrl'), 'BFF mobile has thumbnailUrl');
    assert(!bffKeys.includes('totalAmount') && !bffKeys.includes('createdAt'), 'BFF mobile strips full order fields');

    // GraphQL Mobile
    const gqlMobQuery = `
      query {
        mobileOrders(userId: "usr_1") {
          orderId
          status
          productName
          thumbnailUrl
        }
      }
    `;
    const gqlMobRes = await fetch(`${GRAPHQL_URL}/graphql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: gqlMobQuery })
    });
    const gqlMobJson = await gqlMobRes.json();
    const gqlFirst = gqlMobJson.data.mobileOrders[0];
    const gqlKeys = Object.keys(gqlFirst);

    assert(gqlKeys.length === 4, 'GraphQL mobile strictly requested 4 fields');
    assert(bffFirst.orderId === gqlFirst.orderId, 'Mobile orderId matches across BFF and GraphQL');
    assert(bffFirst.productName === gqlFirst.productName, 'Mobile productName matches across BFF and GraphQL');
  } catch (err: any) {
    assert(false, 'Mobile Payload Validation', err.message);
  }

  // TEST 4: N+1 Problem Reproduction & DataLoader Resolution
  console.log('\n--- Test Suite 4: N+1 Reproduction & DataLoader Resolution ---');
  try {
    // A. GraphQL NAIVE on Large Dataset (50 orders, usr_2)
    const traceNaive = `tr_test_naive_${Date.now()}`;
    const gqlQuery = `
      query {
        webDashboard(userId: "usr_2") {
          orders {
            items {
              product { id name }
            }
          }
        }
      }
    `;

    await fetch(`${GRAPHQL_URL}/graphql`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-trace-id': traceNaive,
        'x-use-dataloader': 'false' // NAIVE MODE
      },
      body: JSON.stringify({ query: gqlQuery })
    });

    const metricsNaive = await getTraceMetrics(traceNaive);
    const naiveProdCalls = metricsNaive?.serviceCalls?.productService || 0;

    // B. GraphQL DATALOADER on Large Dataset (50 orders, usr_2)
    const traceDataLoader = `tr_test_dl_${Date.now()}`;
    await fetch(`${GRAPHQL_URL}/graphql`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-trace-id': traceDataLoader,
        'x-use-dataloader': 'true' // DATALOADER MODE
      },
      body: JSON.stringify({ query: gqlQuery })
    });

    const metricsDataLoader = await getTraceMetrics(traceDataLoader);
    const dlProdCalls = metricsDataLoader?.serviceCalls?.productService || 0;

    console.log(`    ↳ Naive GraphQL Product Service Calls (Large 50 orders): ${naiveProdCalls}`);
    console.log(`    ↳ DataLoader Product Service Calls (Large 50 orders):    ${dlProdCalls}`);

    assert(naiveProdCalls > 10, `N+1 Reproduced: Naive made ${naiveProdCalls} calls to Product Service`);
    assert(dlProdCalls === 1, `N+1 Solved: DataLoader made EXACTLY 1 batch call to Product Service`);
  } catch (err: any) {
    assert(false, 'N+1 Test Suite', err.message);
  }

  // TEST 5: Fault Injection & Graceful Degradation (No Fake Values)
  console.log('\n--- Test Suite 5: Fault Injection & Graceful Degradation Policy ---');
  try {
    // Inject 503 error into running Product Service via API
    await fetch(`${PRODUCT_URL}/api/fault-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'error' })
    });

    // 1. BFF under Product Failure
    const bffFaultRes = await fetch(`${BFF_URL}/api/bff/web/dashboard?userId=usr_1`);
    const bffFaultData = await bffFaultRes.json();

    assert(bffFaultData.user !== null, 'BFF: User is still intact during product failure');
    assert(bffFaultData.orders.length > 0, 'BFF: Orders are still intact during product failure');
    assert(bffFaultData.orders[0].items[0].product === null, 'BFF: Product is null (not fake data)');
    assert(bffFaultData.errors && bffFaultData.errors.length > 0, 'BFF: Error flag is clearly returned');

    // 2. GraphQL under Product Failure
    const gqlFaultQuery = `
      query {
        webDashboard(userId: "usr_1") {
          user { name }
          orders {
            id
            items {
              product { name }
            }
          }
        }
      }
    `;
    const gqlFaultRes = await fetch(`${GRAPHQL_URL}/graphql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: gqlFaultQuery })
    });
    const gqlFaultJson = await gqlFaultRes.json();

    assert(gqlFaultJson.data.webDashboard.user !== null, 'GraphQL: User is intact during product failure');
    assert(gqlFaultJson.data.webDashboard.orders[0].items[0].product === null, 'GraphQL: Product is null (graceful degradation)');

    // Reset faultConfig back to normal via API
    await fetch(`${PRODUCT_URL}/api/fault-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'normal' })
    });

    const verifyReset = await fetch(`${PRODUCT_URL}/api/fault-config`).then(r => r.json());
    assert(verifyReset.mode === 'normal', 'Fault configuration reset back to normal');
  } catch (err: any) {
    assert(false, 'Fault Injection Test', err.message);
  }

  // SUMMARY
  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log(`  VERIFICATION RESULT: ${passCount} PASSED, ${failCount} FAILED`);
  console.log('═══════════════════════════════════════════════════════════════\n');

  if (failCount > 0) {
    process.exit(1);
  }
}

run();
