import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { handleEvent, videoDisplayEnabled } from './event-server.js';

const port = Number(process.env.PORT ?? 8787);
const host = '127.0.0.1';
const portable = process.env.WISH_TREE_PORTABLE === '1';
const files = new Set([
  '/index.html', '/style.css', '/app.js', '/audio.js', '/audio-tick.js',
  '/visualizers.js', '/favicon.svg',
  '/moderator.html', '/moderator.css', '/moderator.js', '/wishes.js', '/event-icon.svg',
  '/display.html', '/display.css', '/display.js', '/tree-scene.js', '/voxel-tree.js', '/voxel-audio.js',
  '/video-tree.js', '/tree-timing.js', '/tree-tier-motion.js', '/tree-video-poster.png',
  '/tree-tiers.json', ...Array.from({ length: 5 }, (_, index) => `/tree-tier-${index + 1}.webp`),
]);
const videoFiles = new Set(['/tree-video-calm.mp4', '/tree-video-dance.mp4']);
const pages = new Map([
  ['/', '/moderator.html'],
  ['/moderator', '/moderator.html'],
  ['/display', '/display.html'],
  ['/lab', '/index.html'],
]);
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
};

if (!Number.isInteger(port) || port < (portable ? 0 : 1) || port > 65535) {
  throw new Error('PORT должен быть целым числом от 1 до 65535.');
}

async function serveVideo(request, response, file) {
  const asset = new URL(`./public${file}`, import.meta.url);
  const { size } = await stat(asset);
  const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes' };
  let start = 0;
  let end = size - 1;
  const range = request.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match?.[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else if (match?.[2]) {
      start = Math.max(0, size - Number(match[2]));
    } else {
      start = size;
    }
    if (start > end) {
      response.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end();
      return;
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = end - start + 1;
  response.writeHead(range ? 206 : 200, headers);
  if (request.method === 'HEAD') response.end();
  else await pipeline(createReadStream(asset, { start, end }), response);
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  const [path, query] = request.url.split('?', 2);
  if (await handleEvent(request, response, path)) return;

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const file = pages.get(path) ?? path;
  if (file === '/display.html' && videoDisplayEnabled) {
    const params = new URLSearchParams(query);
    if (!params.has('renderer')) {
      params.set('renderer', 'video');
      response.writeHead(302, { Location: `${path}?${params}` }).end();
      return;
    }
  }
  if (!files.has(file) && !videoFiles.has(file)) {
    response.writeHead(404).end();
    return;
  }

  try {
    if (videoFiles.has(file)) {
      await serveVideo(request, response, file);
      return;
    }
    const body = await readFile(new URL(`./public${file}`, import.meta.url));
    response.writeHead(200, {
      'Content-Type': mimeTypes[extname(file)],
      'Content-Length': body.length,
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (!response.headersSent && !response.destroyed) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
    }
  }
});

server.on('error', (error) => {
  const message = error.code === 'EADDRINUSE'
    ? `Порт ${port} занят. Укажите свободный порт через PORT.`
    : error.message;
  console.error(portable ? `WISH_TREE_ERROR ${message}` : message);
  process.exitCode = 1;
});

server.listen(port, host, () => {
  const address = server.address();
  if (portable) {
    process.stdin.once('end', () => {
      server.close();
      server.closeAllConnections();
    });
    process.stdin.resume();
    console.log(`WISH_TREE_READY ${address.port}`);
  }
  console.log(`Пульт модератора: http://${host}:${address.port}/`);
  console.log(`Дисплей: http://${host}:${address.port}/display`);
});
