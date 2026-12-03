/** Signs a GoTrue-shaped HS256 access token, for tests. */
export async function signToken(claims: Record<string, unknown>, secret: string, alg = 'HS256'): Promise<string> {
  const enc = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${enc({ alg, typ: 'JWT' })}.${enc(claims)}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))).toString('base64url');
  return `${body}.${signature}`;
}

export const userClaims = (overrides: Record<string, unknown> = {}) => ({
  sub: 'u1',
  role: 'authenticated',
  aud: 'authenticated',
  exp: Math.floor(Date.now() / 1000) + 3600,
  ...overrides,
});
