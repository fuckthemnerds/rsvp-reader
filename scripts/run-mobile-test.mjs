// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { spawn } from 'node:child_process';
import http from 'node:http';

const PORT = 5174;

function checkServer(port, timeoutMs = 10000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    function tryConnect() {
      const req = http.get(`http://localhost:${port}/`, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Server did not start on port ${port} within ${timeoutMs}ms`));
        } else {
          setTimeout(tryConnect, 100);
        }
      });
    }
    tryConnect();
  });
}

const vite = spawn('npx', ['vite', '--port', String(PORT)], {
  stdio: 'pipe',
  detached: false,
});

let cleanedUp = false;
function cleanup() {
  if (cleanedUp) return;
  cleanedUp = true;
  try {
    vite.kill('SIGTERM');
  } catch {
    // ignore
  }
}

process.on('SIGINT', () => {
  cleanup();
  process.exit(130);
});

process.on('SIGTERM', () => {
  cleanup();
  process.exit(143);
});

try {
  await checkServer(PORT, 10000);
} catch (err) {
  console.error('Timed out waiting for Vite server:', err);
  cleanup();
  process.exit(1);
}

const testProc = spawn('node', ['scripts/verify-mobile-rsvp.cjs'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    TEST_PORT: String(PORT),
  },
});

testProc.on('exit', (code, signal) => {
  cleanup();
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});
