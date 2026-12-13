// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
// Point git at the tracked `.githooks/` directory so a fresh clone self-installs
// the commit-msg hook on `npm install`. Runs from `npm run prepare`.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

if (!existsSync('.git')) {
  console.log('[hooks] no .git directory, skipping hook install');
  process.exit(0);
}

const result = spawnSync('git', ['config', 'core.hooksPath', '.githooks'], {
  stdio: 'inherit',
});

if (result.error) {
  console.error('[hooks] failed to set core.hooksPath:', result.error.message);
  process.exit(0);
}

if (result.status !== 0) {
  console.error('[hooks] git config exited', result.status, '- hook not installed');
  process.exit(0);
}

console.log('[hooks] core.hooksPath = .githooks');