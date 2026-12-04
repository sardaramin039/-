import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';

const serverEntry = resolve('dist/app/server/server.mjs');
if (!existsSync(serverEntry)) {
  console.error('Production SSR server bundle was not found. Run npm run build before npm start.');
  process.exit(1);
}

const child = spawn(process.execPath, [serverEntry], {
  cwd: process.cwd(),
  env: { ...process.env, NODE_ENV: 'production' },
  stdio: 'inherit'
});

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    child.kill(signal);
  });
}
child.on('error', error => {
  console.error('[Production] Unable to start Angular SSR server:', error.message);
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
