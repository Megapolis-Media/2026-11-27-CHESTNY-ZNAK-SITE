import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const engine = process.argv[2] || process.env.GODOT_EXE || (process.platform === 'win32' ? 'godot.exe' : 'godot');
const port = Number(process.argv[3] ?? process.env.PORT ?? 8787);
const scene = fileURLToPath(new URL('../native-display/', import.meta.url));

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(engine, ['--path', scene, ...args], { stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('Укажите порт действующего пульта от 1 до 65535.');
  process.exitCode = 1;
} else {
  try {
    const imported = await run(['--headless', '--editor', '--import']);
    process.exitCode = imported || await run(['--rendering-driver', 'vulkan', '--', `--port=${port}`, ...process.argv.slice(4)]);
  } catch (error) {
    console.error(`Не удалось запустить Godot. Укажите путь к Godot 4.7 для Windows. ${error.message}`);
    process.exitCode = 1;
  }
}
