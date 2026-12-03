import { describe, it, expect } from 'vitest';
import { isValidAccessToken } from '../accessToken';
import { signToken, userClaims } from '@/lib/__tests__/jwtFixture';

const SECRET = 'a-test-secret-of-at-least-32-characters';

describe('isValidAccessToken', () => {
  it('accepts an unexpired user token signed with the secret', async () => {
    expect(await isValidAccessToken(await signToken(userClaims(), SECRET), SECRET)).toBe(true);
  });

  it('refuses a token signed with any other secret, or tampered with', async () => {
    expect(await isValidAccessToken(await signToken(userClaims(), 'someone-elses-secret-of-32-characters'), SECRET)).toBe(false);
    const [h, , s] = (await signToken(userClaims(), SECRET)).split('.');
    const forged = Buffer.from(JSON.stringify(userClaims({ sub: 'u2' }))).toString('base64url');
    expect(await isValidAccessToken(`${h}.${forged}.${s}`, SECRET)).toBe(false);
  });

  it('refuses an expired token', async () => {
    const token = await signToken(userClaims({ exp: Math.floor(Date.now() / 1000) - 1 }), SECRET);
    expect(await isValidAccessToken(token, SECRET)).toBe(false);
  });

  it('refuses the anon and service keys: they are not a person', async () => {
    expect(await isValidAccessToken(await signToken({ role: 'anon', exp: 9999999999 }, SECRET), SECRET)).toBe(false);
    expect(await isValidAccessToken(await signToken(userClaims({ role: 'service_role' }), SECRET), SECRET)).toBe(false);
  });

  it('refuses another algorithm, and anything that is not a token', async () => {
    expect(await isValidAccessToken(await signToken(userClaims(), SECRET, 'none'), SECRET)).toBe(false);
    for (const junk of [undefined, '', 'forged', 'a.b.c', '...']) {
      expect(await isValidAccessToken(junk, SECRET)).toBe(false);
    }
  });
});
