// brett/test/admin-pocket-id.test.ts — F142: Admin aus dem Pocket-ID-Haken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminAusPocketId, istAdmin } from '../src/server/auth';

const ID = '11111111-2222-4333-8444-555555555555';
const env = (extra: Record<string, string> = {}) => ({ POCKET_ID_URL: 'http://pi', POCKET_ID_BRETT_API_KEY: 'k', ...extra }) as any;
const antwort = (status: number, body: any = {}) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('Haken gesetzt -> true, fragt den v3-Pfad mit Schlüssel', async () => {
  let gesehen: any;
  const holen = async (url: string, init: any) => { gesehen = { url, init }; return { ok: true, status: 200, json: async () => ({ isAdmin: true }) }; };
  assert.equal(await adminAusPocketId(ID, env(), holen), true);
  assert.equal(gesehen.url, `http://pi/api/admin/users/${ID}`);
  assert.equal(gesehen.init.headers['X-API-KEY'], 'k');
});

test('Haken nicht gesetzt -> false; unbekanntes Konto (404) -> false', async () => {
  assert.equal(await adminAusPocketId(ID, env(), antwort(200, { isAdmin: false })), false);
  assert.equal(await adminAusPocketId(ID, env(), antwort(404)), false);
});

test('keine Auskunft -> null (kein Schlüssel, keine UUID, Fehler, Netz weg)', async () => {
  assert.equal(await adminAusPocketId(ID, env({ POCKET_ID_BRETT_API_KEY: '' }), antwort(200, { isAdmin: true })), null);
  assert.equal(await adminAusPocketId('gekko', env(), antwort(200, { isAdmin: true })), null);
  assert.equal(await adminAusPocketId(ID, env(), antwort(403)), null);
  assert.equal(await adminAusPocketId(ID, env(), async () => { throw new Error('weg'); }), null);
});

test('istAdmin: nur der Haken zählt, keine Auskunft = kein Admin', async () => {
  assert.equal(await istAdmin({ sub: ID, preferred_username: 'notfall' }, env(), antwort(200, { isAdmin: true })), true);
  assert.equal(await istAdmin({ sub: ID, preferred_username: 'klientin' }, env(), antwort(200, { isAdmin: false })), false);
  assert.equal(await istAdmin({ sub: ID, preferred_username: 'gekko' }, env(), antwort(503)), false);
  assert.equal(await istAdmin({ sub: ID, preferred_username: 'gekko', realm_access: { roles: ['admin'] }, isAdmin: true }, env({ POCKET_ID_BRETT_API_KEY: '' }), antwort(200, { isAdmin: true })), false);
});
