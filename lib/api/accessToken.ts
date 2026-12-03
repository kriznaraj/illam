/**
 * Checks a signed-in user's access token here, without a round trip to the login service.
 *
 * GoTrue signs access tokens with JWT_SECRET (HS256), the same secret PostgREST checks them
 * with. A token that verifies is as trustworthy as GoTrue's own answer, apart from a sign-out
 * elsewhere, which it outlives until it expires (an hour at most): PostgREST accepts it for that
 * hour anyway. Anything this cannot vouch for goes back to the login service (see proxy.ts).
 */

const encoder = new TextEncoder();
let cached: { secret: string; key: Promise<CryptoKey> } | null = null;

function hmacKey(secret: string): Promise<CryptoKey> {
  if (cached?.secret !== secret) {
    cached = {
      secret,
      key: crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']),
    };
  }
  return cached.key;
}

function base64url(part: string): Uint8Array<ArrayBuffer> {
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** True only for an unexpired user token that JWT_SECRET signed. Never throws. */
export async function isValidAccessToken(token: string | undefined, secret: string, now = Date.now()): Promise<boolean> {
  if (!token || !secret) return false;
  try {
    const [header, payload, signature] = token.split('.');
    if (!header || !payload || !signature) return false;
    if (JSON.parse(new TextDecoder().decode(base64url(header))).alg !== 'HS256') return false;
    const signed = await crypto.subtle.verify('HMAC', await hmacKey(secret), base64url(signature), encoder.encode(`${header}.${payload}`));
    if (!signed) return false;
    const claims = JSON.parse(new TextDecoder().decode(base64url(payload)));
    return (
      typeof claims.sub === 'string' &&
      claims.sub.length > 0 &&
      claims.role === 'authenticated' &&
      typeof claims.exp === 'number' &&
      claims.exp * 1000 > now
    );
  } catch {
    return false;
  }
}
