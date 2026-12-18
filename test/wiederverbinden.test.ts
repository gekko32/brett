// brett/test/wiederverbinden.test.ts — F143: Wiederverbinden mit Bremse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wartezeit, pfoertnerSperrt, pfoertnerAbgemeldet } from '../src/client/wiederverbinden';

test('wartezeit wächst von 2 s bis höchstens 30 s', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 50].map(wartezeit), [2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  assert.equal(wartezeit(-3), 2000);
});

test('pfoertnerSperrt erkennt Weiterleitung zur Anmeldung und 401/403', () => {
  assert.equal(pfoertnerSperrt({ type: 'opaqueredirect', status: 0 }), true);
  assert.equal(pfoertnerSperrt({ type: 'basic', status: 401 }), true);
  assert.equal(pfoertnerSperrt({ type: 'basic', status: 403 }), true);
  assert.equal(pfoertnerSperrt({ type: 'basic', status: 200 }), false);
  assert.equal(pfoertnerSperrt({ type: 'basic', status: 502 }), false);
});

test('pfoertnerAbgemeldet fragt den Pförtner-Prüfpunkt ohne Weiterleitung', async () => {
  let gesehen: any = null;
  const ab = await pfoertnerAbgemeldet(async (url, init) => { gesehen = { url, init }; return { type: 'opaqueredirect', status: 0 }; });
  assert.equal(ab, true);
  assert.equal(gesehen.url, '/oauth2/auth');
  assert.equal(gesehen.init.redirect, 'manual');
  assert.equal(gesehen.init.cache, 'no-store');
});

test('pfoertnerAbgemeldet: Netzfehler gilt nicht als abgemeldet (weiter versuchen)', async () => {
  assert.equal(await pfoertnerAbgemeldet(async () => { throw new TypeError('offline'); }), false);
  assert.equal(await pfoertnerAbgemeldet(async () => ({ type: 'basic', status: 202 })), false);
  assert.equal(await pfoertnerAbgemeldet(async () => ({ type: 'basic', status: 404 })), false); // lokal ohne Pförtner
});
