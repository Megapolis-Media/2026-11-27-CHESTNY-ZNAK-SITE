import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { handleEvent } from './event-server.js';

const port = Number(process.env.PORT ?? 8787);
const host = '127.0.0.1';
const portable = process.env.WISH_TREE_PORTABLE === '1';
const files = new Set([
  '/index.html', '/style.css', '/app.js', '/audio.js', '/audio-tick.js',
  '/visualizers.js', '/favicon.svg',
  '/moderator.html', '/moderator.css', '/moderator.js', '/wishes.js', '/event-icon.svg',
  '/display.html', '/display.css', '/display.js', '/tree-scene.js', '/voxel-tree.js', '/voxel-audio.js',
  '/scene-timing.js', '/soundtrack.js',
  '/sound-scan.ogg', '/sound-dance.ogg', '/sound-roll-start.wav', '/sound-roll-loop.wav',
  '/sound-roll-stop.ogg', '/sound-reveal.ogg', '/sound-wish.ogg', '/sound-return.wav',
]);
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
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

if (!Number.isInteger(port) || port < (portable ? 0 : 1) || port > 65535) {
  throw new Error('PORT должен быть целым числом от 1 до 65535.');
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  const path = request.url.split('?')[0];
  if (await handleEvent(request, response, path)) return;

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const file = pages.get(path) ?? path;
  if (!files.has(file)) {
    response.writeHead(404).end();
    return;
  }

  try {
    const body = await readFile(new URL(`./public${file}`, import.meta.url));
    response.writeHead(200, {
      'Content-Type': mimeTypes[extname(file)],
      'Content-Length': body.length,
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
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
