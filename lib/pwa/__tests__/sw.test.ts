// @vitest-environment node
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it, vi } from 'vitest';

/** Loads public/sw.js with a stand-in `self` and returns its fetch handler. */
function loadFetchHandler() {
  const handlers: Record<string, (event: unknown) => void> = {};
  const self = {
    location: { origin: 'https://illam.example.com' },
    addEventListener: (type: string, fn: (event: unknown) => void) => (handlers[type] = fn),
  };
  new Function('self', 'caches', 'fetch', readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8'))(self, { match: () => new Promise(() => {}) }, vi.fn());
  return (path: string, mode = 'cors') => {
    const respondWith = vi.fn();
    handlers.fetch({ request: { url: `https://illam.example.com${path}`, mode }, respondWith });
    return respondWith.mock.calls.length > 0;
  };
}

describe('service worker', () => {
  const handles = loadFetchHandler();

  it('never answers data or sign-in requests from its cache', () => {
    expect(handles('/rest/v1/expenses?select=*&date=gte.2026-12-01')).toBe(false);
    expect(handles('/auth/v1/user')).toBe(false);
    expect(handles('/some/future/route')).toBe(false);
  });

  it('serves icons and the offline page from its cache', () => {
    expect(handles('/icon-192.png')).toBe(true);
    expect(handles('/offline.html')).toBe(true);
  });
});
