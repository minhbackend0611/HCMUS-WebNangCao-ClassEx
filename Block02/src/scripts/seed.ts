import { initUserDb } from '../services/user-service/db.js';
import { initOrderDb, seedOrders } from '../services/order-service/db.js';
import { initProductDb, seedProducts } from '../services/product-service/db.js';

console.log('--- Initializing & Seeding Microservice Databases ---');

initUserDb();
console.log('✓ User Service DB initialized (user.db): 2 Users');

initOrderDb();
seedOrders();
console.log('✓ Order Service DB initialized (order.db): 10 Small Orders (usr_1) + 50 Large Orders (usr_2)');

initProductDb();
seedProducts();
console.log('✓ Product Service DB initialized (product.db): 8 Products (3 reused in Small, 8 in Large)');

console.log('✓ All 3 databases successfully seeded and isolated!');
