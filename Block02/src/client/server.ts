import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();
const publicDir = path.resolve(__dirname, 'public');

app.use(express.static(publicDir));

app.get('/health', (req, res) => {
  res.json({ service: 'client-server', status: 'ok', port: 5000 });
});

export const PORT = 5000;

if (process.argv[1] && process.argv[1].includes('client/server')) {
  app.listen(PORT, () => {
    console.log(`[Client Web Server] Running on http://localhost:${PORT}`);
  });
}
