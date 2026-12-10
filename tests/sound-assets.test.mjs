import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';

test('the local server serves every soundtrack asset with its audio MIME type', async t => {
  const server = spawn(process.execPath, ['server.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: '0', WISH_TREE_PORTABLE: '1' },
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  t.after(() => server.kill());
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Test server did not start')), 5000);
    server.once('error', reject);
    server.once('exit', code => { clearTimeout(timer); reject(new Error(`Test server exited: ${code}`)); });
    let output = '';
    server.stdout.on('data', data => {
      output += data;
      const ready = /WISH_TREE_READY (\d+)/.exec(output);
      if (ready) { clearTimeout(timer); resolve(ready[1]); }
    });
  });
  const files = ['sound-scan.ogg', 'sound-dance.ogg', 'sound-roll-start.wav', 'sound-roll-loop.wav',
    'sound-roll-stop.ogg', 'sound-reveal.ogg', 'sound-wish.ogg', 'sound-return.wav'];
  for (const file of files) {
    const response = await fetch(`http://127.0.0.1:${port}/${file}`);
    assert.equal(response.status, 200, file);
    assert.equal(response.headers.get('content-type'), file.endsWith('.wav') ? 'audio/wav' : 'audio/ogg');
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.ok(bytes.length > 1000);
    assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), file.endsWith('.wav') ? 'RIFF' : 'OggS');
  }
  assert.equal((await fetch(`http://127.0.0.1:${port}/scene-timing.js`)).status, 200);
  assert.equal((await fetch(`http://127.0.0.1:${port}/soundtrack.js`)).status, 200);
  assert.equal((await fetch(`http://127.0.0.1:${port}/sound-unknown.wav`)).status, 404);
});
