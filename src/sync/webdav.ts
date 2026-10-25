/**
 * WebDAV sync transport.
 *
 * Uses basic HTTP/WebDAV verbs (PROPFIND, GET, PUT, DELETE) against a WebDAV endpoint.
 * Requires username/password for auth.
 */

import type { SyncState, SyncTransport, SyncResult, SyncError } from './types';

/** WebDAV transport using fetch. */
export class WebDavSyncTransport {
  private baseUrl: string;
  private authHeader: string;

  constructor(url: string, username: string, password: string) {
    // Ensure URL ends with /
    this.baseUrl = url.endsWith('/') ? url : url + '/';
    const credentials = btoa(`${username}:${password}`);
    this.authHeader = `Basic ${credentials}`;
  }

  private objectUrl(bookId: string): string {
    const md5 = bookId.startsWith('foliate:') ? bookId.slice(8) : bookId;
    return `${this.baseUrl}${md5}.json`;
  }

  private async request<T>(url: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(url, {
      ...options,
      headers: {
        'Authorization': this.authHeader,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
    if (!response.ok) {
      if (response.status === 404) throw new Error('not found');
      throw new Error(`WebDAV ${response.status}: ${response.statusText}`);
    }
    if (response.status === 204) return undefined as T;
    return response.json();
  }

  async read(bookId: string): Promise<SyncResult> {
    try {
      const state = await this.request<SyncState>(this.objectUrl(bookId), { method: 'GET' });
      return { ok: true, state };
    } catch (err) {
      if (String(err).includes('not found')) {
        return { ok: false, error: { kind: 'not-found', bookId } };
      }
      return { ok: false, error: { kind: 'io-error', reason: String(err) } };
    }
  }

  async write(state: SyncState): Promise<SyncResult> {
    const json = JSON.stringify(state);
    const size = new TextEncoder().encode(json).length;
    if (size > 15_360) {
      return { ok: false, error: { kind: 'oversize', size, limit: 15_360 } };
    }
    try {
      await this.request(this.objectUrl(state.bookId), {
        method: 'PUT',
        body: json,
      });
      return { ok: true, state };
    } catch (err) {
      return { ok: false, error: { kind: 'io-error', reason: String(err) } };
    }
  }

  async delete(bookId: string): Promise<void> {
    try {
      await this.request(this.objectUrl(bookId), { method: 'DELETE' });
    } catch {
      // ignore
    }
  }

  async list(): Promise<string[]> {
    try {
      // PROPFIND to list collection
      const response = await fetch(this.baseUrl, {
        method: 'PROPFIND',
        headers: { 'Authorization': this.authHeader, 'Depth': '1' },
        body: `<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/></d:prop></d:propfind>`,
      });
      if (!response.ok) return [];
      const xml = await response.text();
      // Parse displayname for .json files
      const parser = new DOMParser();
      const doc = parser.parseFromString(xml, 'application/xml');
      const displayNames = doc.getElementsByTagNameNS('DAV:', 'displayname');
      const names: string[] = [];
      for (let i = 0; i < displayNames.length; i += 1) {
        const node = displayNames.item(i);
        if (!node) continue;
        const name = node.textContent?.trim();
        if (name?.endsWith('.json') && name !== 'index.json') {
          names.push(`foliate:${name.slice(0, -5)}`);
        }
      }
      return names;
    } catch {
      return [];
    }
  }
}

/** Create a WebDAV transport from config. */
export function createWebDavTransport(
  url: string,
  username: string,
  password: string,
): WebDavSyncTransport {
  return new WebDavSyncTransport(url, username, password);
}