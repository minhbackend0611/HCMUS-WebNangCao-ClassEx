import { app as userApp, PORT as USER_PORT } from '../services/user-service/index.js';
import { app as orderApp, PORT as ORDER_PORT } from '../services/order-service/index.js';
import { app as productApp, PORT as PRODUCT_PORT } from '../services/product-service/index.js';
import { app as bffApp, PORT as BFF_PORT } from '../gateways/bff-service/index.js';
import { app as graphqlApp, PORT as GRAPHQL_PORT } from '../gateways/graphql-gateway/index.js';
import { app as clientApp, PORT as CLIENT_PORT } from '../client/server.js';
import { initUserDb } from '../services/user-service/db.js';
import { initOrderDb } from '../services/order-service/db.js';
import { initProductDb } from '../services/product-service/db.js';

console.log('🚀 Booting all Block 02 services & gateways...\n');

// Ensure DBs initialized
initUserDb();
initOrderDb();
initProductDb();

const servers = [
  { name: 'User Service     ', port: USER_PORT, app: userApp },
  { name: 'Order Service    ', port: ORDER_PORT, app: orderApp },
  { name: 'Product Service  ', port: PRODUCT_PORT, app: productApp },
  { name: 'BFF Gateway      ', port: BFF_PORT, app: bffApp },
  { name: 'GraphQL Gateway  ', port: GRAPHQL_PORT, app: graphqlApp },
  { name: 'Web Client UI    ', port: CLIENT_PORT, app: clientApp },
];

for (const s of servers) {
  s.app.listen(s.port, () => {
    console.log(`✓ [${s.name}] listening at http://localhost:${s.port}`);
  });
}

console.log('\n🌟 System fully operational! Open http://localhost:5000 to interact with the Dashboard.');
