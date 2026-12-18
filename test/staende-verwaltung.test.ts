// F146: Hilfsfunktionen der Stände-Verwaltung im Steuerpult.
import { test } from 'node:test';
import assert from 'node:assert';
import { passtFilter, ersatzBeschriftung } from '../src/client/staende-verwaltung';
import { PERSONEN_KATALOG } from '../src/client/person-catalog';

const TAG = 86400000;
const jetzt = Date.parse('2026-12-18T12:00:00Z');

test('Filter: ohne/mit Klient, alle', () => {
  const ohne = { customer_id: null, verfaellt_am: null };
  const mit = { customer_id: 'k1', verfaellt_am: null };
  assert.equal(passtFilter(ohne, 'ohne', jetzt), true);
  assert.equal(passtFilter(mit, 'ohne', jetzt), false);
  assert.equal(passtFilter(mit, 'mit', jetzt), true);
  assert.equal(passtFilter(ohne, 'alle', jetzt), true);
});

test('Filter „bald fällig“: nur mit Datum innerhalb 14 Tagen', () => {
  const bald = { customer_id: null, verfaellt_am: new Date(jetzt + 10 * TAG).toISOString() };
  const spaet = { customer_id: null, verfaellt_am: new Date(jetzt + 40 * TAG).toISOString() };
  const offen = { customer_id: 'k1', verfaellt_am: null };
  assert.equal(passtFilter(bald, 'faellig', jetzt), true);
  assert.equal(passtFilter(spaet, 'faellig', jetzt), false);
  assert.equal(passtFilter(offen, 'faellig', jetzt), false);
});

test('Ersatzbeschriftung: Rolle, sonst „Person n“', () => {
  const rolle = PERSONEN_KATALOG[0].rollen[0];
  const text = ersatzBeschriftung(rolle.key, 1);
  assert.ok(text.length > 0);
  assert.ok(!/Person/.test(text) || rolle.label.includes('Person'));
  assert.match(ersatzBeschriftung(undefined, 3), /3/);
  assert.match(ersatzBeschriftung('gibt-es-nicht', 4), /4/);
});
