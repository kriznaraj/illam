import { describe, it, expect, vi } from 'vitest';
import { sharedFetch } from '../useClientCache';

describe('sharedFetch', () => {
  it('makes one request for callers that ask for the same key at once', async () => {
    let resolve!: (v: string) => void;
    const fetcher = vi.fn(() => new Promise<string>((r) => (resolve = r)));

    const a = sharedFetch('inbox-attention-3', fetcher);
    const b = sharedFetch('inbox-attention-3', fetcher);
    resolve('items');

    expect(await a).toBe('items');
    expect(await b).toBe('items');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('asks again once the first request is done, and keeps keys apart', async () => {
    const fetcher = vi.fn(async () => 'fresh');

    await sharedFetch('k', fetcher);
    await sharedFetch('k', fetcher);
    await sharedFetch('other', fetcher);

    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('lets the next caller retry after a failure', async () => {
    const failing = vi.fn(async () => {
      throw new Error('offline');
    });
    await expect(sharedFetch('k2', failing)).rejects.toThrow('offline');
    expect(await sharedFetch('k2', async () => 'ok')).toBe('ok');
  });
});
