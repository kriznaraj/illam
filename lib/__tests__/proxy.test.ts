import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { signToken, userClaims } from './jwtFixture';

// The auth client is mocked: what matters is which answer the proxy trusts.
const auth = { getUser: vi.fn(), getSession: vi.fn() };
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth }) }));

const { proxy } = await import('../../proxy');
const req = (path: string) => new NextRequest(new URL(path, 'https://illam.example.com'));

describe('proxy', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv('JWT_SECRET', '');
    auth.getUser.mockReset();
    auth.getSession.mockReset();
    // A session read straight from the cookie: present, but never checked with the server.
    auth.getSession.mockResolvedValue({ data: { session: { access_token: 'forged' } }, error: null });
  });

  it('refuses an API call when the server does not vouch for the user, whatever the cookie says', async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid JWT' } });

    const res = await proxy(req('/api/expenses'));

    expect(res.status).toBe(401);
  });

  it('sends a page request to login when the user is not verified', async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid JWT' } });

    const res = await proxy(req('/expenses'));

    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/login?next=%2Fexpenses');
  });

  it('lets a verified user through', async () => {
    auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });

    const res = await proxy(req('/api/expenses'));

    expect(res.status).toBe(200);
  });

  it('serves the public runtime config without a session (the login page needs it)', async () => {
    const res = await proxy(req('/api/runtime-config'));

    expect(res.status).toBe(200);
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it('leaves the signed Gmail routes to check their own signatures', async () => {
    const res = await proxy(req('/api/inbox/ingest'));

    expect(res.status).toBe(200);
    expect(auth.getUser).not.toHaveBeenCalled();
  });
});

describe('proxy with JWT_SECRET: checks the token itself', () => {
  const SECRET = 'a-test-secret-of-at-least-32-characters';
  const session = (access_token: string) => ({ data: { session: { access_token } }, error: null });

  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', SECRET);
    auth.getUser.mockReset();
    auth.getSession.mockReset();
  });

  it('lets a user through on a token it signed, without asking the login service', async () => {
    auth.getSession.mockResolvedValue(session(await signToken(userClaims(), SECRET)));

    const res = await proxy(req('/api/expenses'));

    expect(res.status).toBe(200);
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it('puts a token it cannot vouch for to the login service, and refuses when that does too', async () => {
    auth.getSession.mockResolvedValue(session(await signToken(userClaims(), 'someone-elses-secret-of-32-characters')));
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid JWT' } });

    const res = await proxy(req('/api/expenses'));

    expect(res.status).toBe(401);
    expect(auth.getUser).toHaveBeenCalled();
  });

  it('sends a visitor with no session to login', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });

    const res = await proxy(req('/home'));

    expect(res.status).toBe(307);
    expect(auth.getUser).not.toHaveBeenCalled();
  });
});
