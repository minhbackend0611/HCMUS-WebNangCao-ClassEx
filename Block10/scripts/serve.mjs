import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLabServer, labPrefix } from './lab-server.mjs';

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jsonl': 'application/x-ndjson; charset=utf-8',
};

export async function serve(root, port) {
  const lab = createLabServer(join(root, labPrefix));
  const server = createServer(async (request, response) => {
    const notFound = () => {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Không tìm thấy');
    };
    const sendAsset = async path => {
      try {
        if (path.endsWith('/')) path += 'index.html';
        const file = resolve(root, '.' + path);
        const offset = relative(root, file);
        if (!offset || offset.startsWith('..')) return notFound();
        const bytes = await readFile(file);
        response.writeHead(200, { 'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
        response.end(bytes);
      } catch { notFound(); }
    };
    try {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname.startsWith(labPrefix)) return await lab(request, response, url, sendAsset);
      return await sendAsset(decodeURIComponent(url.pathname));
    } catch {
      notFound();
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.cwd(), process.env.SHOPLITE_DIST_DIR || 'dist');
  const server = await serve(root, Number(process.env.SHOPLITE_PORT ?? 4173));
  console.log('ShopLite: http://127.0.0.1:' + server.address().port + '/Block10/');
}
