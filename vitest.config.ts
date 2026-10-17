import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'engine',
          environment: 'node',
          include: ['tests/**/*.test.ts'],
          exclude: ['tests/ingest/**'],
          passWithNoTests: true,
        },
      },
      {
        test: {
          name: 'ingest',
          environment: 'jsdom',
          include: ['tests/ingest/**/*.test.ts'],
          passWithNoTests: true,
        },
      },
    ],
  },
});
