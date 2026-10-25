import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createGoogleDriveTransport } from '../../src/sync/gdrive';

describe('Google Drive transport', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('read returns not-found without creating a file', async () => {
    const fetchMock = vi.fn(async (url: string, init?: { method?: string }) => {
      if (url.includes('/files?')) {
        return { ok: true, status: 200, json: async () => ({ files: [] }) } as unknown as Response;
      }
      throw new Error('unexpected url ' + url);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const transport = createGoogleDriveTransport('token');
    const res = await transport.read('foliate:missingmd5');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.kind).toBe('not-found');
    // No POST/create call should have happened.
    const posts = fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST');
    expect(posts.length).toBe(0);
  });

  it('read handles empty body as not-found', async () => {
    const fetchMock = vi.fn(async (url: string, init?: { method?: string }) => {
      if (url.includes('/files?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ files: [{ id: 'f1', name: 'x.json' }] }),
        } as unknown as Response;
      }
      if (url.includes('alt=media')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({}),
          text: async () => '',
        } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const transport = createGoogleDriveTransport('token');
    const res = await transport.read('foliate:emptybody');
    // Empty body → not-found (or io-error acceptable); ensure no crash
    expect(res.ok).toBe(false);
  });
});
