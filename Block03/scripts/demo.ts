import { startDemoServer } from './demo-server.js';
const mode = process.argv.find((a) => a.startsWith('--mode='))?.split('=')[1] ?? 'rest';
if (!['rest', 'grpc-v1', 'grpc-v2'].includes(mode))
  throw new Error('Use --mode=rest|grpc-v1|grpc-v2');
const version = process.argv.find((a) => a.startsWith('--server='))?.split('=')[1];
if (version && version !== 'v1' && version !== 'v2') throw new Error('Use --server=v1|v2');
const order = mode === 'rest' ? 'rest' : mode === 'grpc-v1' ? 'v1' : 'v2';
const demo = await startDemoServer({
  selection: {
    order,
    inventory: order === 'rest' ? 'rest' : ((version as 'v1' | 'v2' | undefined) ?? order),
  },
  delayMs: Number(process.env.INVENTORY_DELAY_MS ?? 0),
  port: Number(process.env.ORDER_PORT ?? 8080),
  orderPort: Number(process.env.ORDER_INTERNAL_PORT ?? 8081),
  inventoryPort: Number(process.env.INVENTORY_PORT ?? 9090),
});
console.log(`Demo: ${demo.url} — Chuyển Order API / Inventory trực tiếp trên UI.`);
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await demo.stop();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
