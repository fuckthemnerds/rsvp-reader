import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLocalTransport, setMockInvoke, type SyncState } from '../../src/sync/index';

describe('LocalSyncTransport IPC parameter contract and atomic write safety', () => {
  interface CapturedCall {
    cmd: string;
    args: Record<string, unknown>;
  }

  const calls: CapturedCall[] = [];
  const memFiles = new Map<string, string>();

  const testInvoke = async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
    calls.push({ cmd, args: args ?? {} });
    if (cmd === 'sync_write') {
      const path = args?.path as string;
      const content = args?.content as string;
      memFiles.set(path, content);
      return;
    }
    if (cmd === 'sync_read') {
      const path = args?.path as string;
      const val = memFiles.get(path);
      if (!val) throw new Error('File not found (ENOENT)');
      return val;
    }
    if (cmd === 'sync_delete') {
      const path = args?.path as string;
      memFiles.delete(path);
      return;
    }
    if (cmd === 'sync_list') {
      return ['e2fc714c4727ee9395f324cd2e7f331f.json'];
    }
    throw new Error(`Unknown command ${cmd}`);
  };

  beforeEach(() => {
    calls.length = 0;
    memFiles.clear();
    setMockInvoke(testInvoke as unknown as typeof import('@tauri-apps/api/core').invoke);
  });

  afterEach(() => {
    setMockInvoke(null);
  });

  const sampleState: SyncState = {
    bookId: 'foliate:e2fc714c4727ee9395f324cd2e7f331f',
    tokenIndex: 120,
    locator: { kind: 'cfi', cfi: '/6/4[ch1]!/4/2/10' },
    wpm: 320,
    bookmarks: [],
    lastModified: 1700000000000,
    version: 1,
  };

  it('writeRaw invokes sync_write with parameter "content" (never "contents")', async () => {
    const transport = createLocalTransport('/storage/rsvp');
    const rawContent = JSON.stringify([{ id: 'note-1', text: 'Hello' }]);

    await transport.writeRaw('e2fc714c4727ee9395f324cd2e7f331f.notes.json', rawContent);

    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call).toBeDefined();
    if (!call) throw new Error('Expected call to be defined');
    expect(call.cmd).toBe('sync_write');

    // Crucial check: parameter key MUST be 'content' matching Rust fn sync_write(path, content)
    expect(call.args).toHaveProperty('content');
    expect(call.args).not.toHaveProperty('contents');
    expect(call.args.content).toBe(rawContent);
    expect(call.args.path).toBe('/storage/rsvp/e2fc714c4727ee9395f324cd2e7f331f.notes.json');
  });

  it('write invokes sync_write with parameter "content" (matching Rust)', async () => {
    const transport = createLocalTransport('/storage/rsvp');
    const res = await transport.write(sampleState);

    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call).toBeDefined();
    if (!call) throw new Error('Expected call to be defined');
    expect(call.cmd).toBe('sync_write');
    expect(call.args).toHaveProperty('content');
    expect(call.args).not.toHaveProperty('contents');
    expect(call.args.path).toBe('/storage/rsvp/e2fc714c4727ee9395f324cd2e7f331f.json');
    expect(JSON.parse(call.args.content as string)).toEqual(sampleState);
  });

  it('customInvoke injection passes custom invoke function to LocalSyncTransport', async () => {
    const customCalls: CapturedCall[] = [];
    const customInvoke = async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
      customCalls.push({ cmd, args: args ?? {} });
      return undefined;
    };

    const transport = createLocalTransport(
      '/custom/path',
      customInvoke as unknown as typeof import('@tauri-apps/api/core').invoke,
    );
    await transport.writeRaw('test.json', '{"test":true}');

    expect(customCalls).toHaveLength(1);
    expect(customCalls[0]?.cmd).toBe('sync_write');
    expect(customCalls[0]?.args.content).toBe('{"test":true}');
    expect(calls).toHaveLength(0); // Global mockInvoke should NOT have been called
  });

  it('readRaw invokes sync_read and returns content or null on error', async () => {
    const transport = createLocalTransport('/storage/rsvp');
    memFiles.set('/storage/rsvp/notes.json', '{"notes":[]}');

    const result = await transport.readRaw('notes.json');
    expect(result).toBe('{"notes":[]}');

    const missing = await transport.readRaw('missing.json');
    expect(missing).toBeNull();
  });

  it('list queries sync_list and maps .json filenames to foliate: IDs', async () => {
    const transport = createLocalTransport('/storage/rsvp');
    const list = await transport.list();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.cmd).toBe('sync_list');
    expect(calls[0]?.args).toEqual({ dir: '/storage/rsvp' });
    expect(list).toEqual(['foliate:e2fc714c4727ee9395f324cd2e7f331f']);
  });

  it('handles IPC errors gracefully with io-error result', async () => {
    const errorInvoke = async (): Promise<unknown> => {
      throw new Error('Permission denied on storage');
    };

    const transport = createLocalTransport(
      '/storage/rsvp',
      errorInvoke as unknown as typeof import('@tauri-apps/api/core').invoke,
    );
    const res = await transport.write(sampleState);

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.kind).toBe('io-error');
      if (res.error.kind === 'io-error') {
        expect(res.error.reason).toContain('Permission denied on storage');
      }
    }
  });
});
