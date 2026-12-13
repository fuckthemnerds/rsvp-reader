// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/engine/**/*.ts', 'src/storage/**/*.ts', 'src/sync/**/*.ts', 'src/scraper/**/*.ts'],
      thresholds: {
        'src/engine/**/*.ts': {
          statements: 90,
          branches: 85,
          functions: 90,
          lines: 90,
        },
        'src/storage/**/*.ts': {
          statements: 75,
          branches: 60,
          functions: 75,
          lines: 75,
        },
        'src/sync/**/*.ts': {
          statements: 80,
          branches: 65,
          functions: 80,
          lines: 80,
        },
        'src/scraper/**/*.ts': {
          statements: 75,
          branches: 65,
          functions: 75,
          lines: 75,
        },
      },
    },
    projects: [
      {
        test: {
          name: 'engine',
          environment: 'node',
          include: ['tests/**/*.test.ts'],
          exclude: ['tests/ingest/**'],
        },
      },
      {
        test: {
          name: 'ingest',
          environment: 'jsdom',
          include: ['tests/ingest/**/*.test.ts'],
        },
      },
    ],
  },
});
