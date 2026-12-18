// brett/test/staende-pflege.test.ts — F146: Verfall und anonyme Vorlagen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anonymisiereStand, pruefeIds, verfallModus, verfallLauf, verfallProtokoll,
  FAELLIG_SQL, VERFAELLT_AM_SQL, TAGE_OHNE_KLIENT, TAGE_NACH_AKTENSCHLUSS,
} from '../src/server/staende-pflege';
import { buildSnapshotListQuery } from '../src/server/routes/snapshots';
import { istUuid } from '../src/server/routes/klienten';

const ID = '11111111-2222-4333-8444-555555555555';

// ── Anonymisieren ───────────────────────────────────────────────────────────
const stand = {
  figures: [
    { id: 'f1', x: 1, z: 2, facingY: 0.5, label: 'Anna Beispiel', note: 'sagt: Mama hört nie zu', ownerId: 'u1', possessor: 'p1',
      hidden: true, role: 'mutter', color: '#f00', appearance: { body: 'frau', secret: 'x' }, figureType: 'coachee' },
    { id: 'f2', x: 3, z: 4, facingY: 0, label: 'Ben', appearance: {} },
    { id: '__regiebuch_frage__', text: 'Was fehlt Anna?' },
  ],
  lines: [{ id: 'l1', fromId: 'f1', toId: 'f2', lineType: 'tension', art: 'konflikt', label: 'Anna ↔ Ben', createdBy: 'u1' }],
  zones: [{ id: 'z1', x: 0, z: 0, shape: 'rect', width: 2, label: 'Wohnung Beispielstraße', createdBy: 'u1' }],
  anchors: [{ id: 'a1', x: 1, z: 1, label: 'Anna Schule', color: '#0f0' }],
  optik: { floor: 'holz', sky: 'day', geheim: 'x' },
  moebel: [{ id: 'm1', art: 'tisch', x: 0, z: 0, facingY: 0, laenge: 2, besitzer: 'Anna' }],
  roles: { 'u-uuid': 'leader' }, sessionCode: 'ABC123', adminTokenHolder: 'u-uuid', participants: [{ name: 'Anna' }],
  sitzungsnotiz: 'Anna weinte', customer_id: ID,
};

test('anonymisiereStand: keine Namen, Notizen, Sitzungs- oder Personendaten', () => {
  const v = anonymisiereStand(stand, { figuren: { f1: 'Mutter' } });
  const json = JSON.stringify(v);
  for (const verboten of ['Anna', 'Ben', 'Mama', 'Beispielstraße', 'ABC123', 'u-uuid', 'u1', 'p1', 'sitzungsnotiz', 'geheim', 'secret', 'besitzer', 'customer_id', 'regiebuch']) {
    assert.ok(!json.includes(verboten), `darf nicht enthalten: ${verboten}`);
  }
  assert.deepEqual(Object.keys(v).sort(), ['anchors', 'figures', 'lines', 'moebel', 'optik', 'zones']);
});

test('anonymisiereStand: Aufstellung bleibt erhalten, Beschriftung aus der Vorschau', () => {
  const v = anonymisiereStand(stand, { figuren: { f1: '  Mutter  ' }, linien: { l1: 'Konflikt' }, zonen: { z1: 'Zuhause' } });
  assert.equal(v.figures.length, 2);
  assert.deepEqual(v.figures[0], { id: 'f1', x: 1, z: 2, facingY: 0.5, color: '#f00', figureType: 'coachee', role: 'mutter', appearance: { body: 'frau' }, label: 'Mutter' });
  assert.equal(v.figures[1].label, 'Person 2');
  assert.deepEqual(v.lines[0], { id: 'l1', fromId: 'f1', toId: 'f2', lineType: 'tension', art: 'konflikt', label: 'Konflikt' });
  assert.equal(v.zones[0].label, 'Zuhause');
  assert.equal(v.zones[0].width, 2);
  assert.equal(v.anchors[0].label, undefined, 'Anker ohne Vorschau-Angabe: ohne Beschriftung');
  assert.deepEqual(v.optik, { floor: 'holz', sky: 'day' });
  assert.deepEqual(v.moebel[0], { id: 'm1', art: 'tisch', x: 0, z: 0, facingY: 0, laenge: 2 });
});

test('anonymisiereStand: Figuren als Objekt, leere und fremde Beschriftungen', () => {
  const v = anonymisiereStand({ figures: { a: { id: 'a', x: 0, z: 0, label: 'X' } } }, { figuren: { a: '   ', b: 'nie' } as any });
  assert.equal(v.figures[0].label, 'Person 1');
  const lang = anonymisiereStand({ figures: [{ id: 'a' }] }, { figuren: { a: 'x'.repeat(500) } });
  assert.equal(lang.figures[0].label.length, 60);
  assert.deepEqual(anonymisiereStand(null as any), { figures: [], lines: [], zones: [], anchors: [], optik: {}, moebel: [] });
});

// ── IDs, Schalter ───────────────────────────────────────────────────────────
test('pruefeIds: nur 1–200 UUIDs, Doppelte entfernt', () => {
  assert.deepEqual(pruefeIds([ID, ID], istUuid), [ID]);
  assert.equal(pruefeIds([], istUuid), null);
  assert.equal(pruefeIds(['x'], istUuid), null);
  assert.equal(pruefeIds('x' as any, istUuid), null);
  assert.equal(pruefeIds(Array(201).fill(ID), istUuid), null);
});

test('verfallModus: Standard Probe, sonst scharf/aus', () => {
  assert.equal(verfallModus({} as any), 'probe');
  assert.equal(verfallModus({ BRETT_STAENDE_VERFALL: 'SCHARF' } as any), 'scharf');
  assert.equal(verfallModus({ BRETT_STAENDE_VERFALL: 'aus' } as any), 'aus');
  assert.equal(verfallModus({ BRETT_STAENDE_VERFALL: 'quatsch' } as any), 'probe');
});

// ── Verfall-Lauf ────────────────────────────────────────────────────────────
function pool(faellig: string[] = ['id-1', 'id-2']) {
  const sql: string[] = [];
  return {
    sql,
    query: async (s: string) => {
      sql.push(s);
      if (s.includes('to_regclass')) return { rows: [{ da: true }] };
      if (s.startsWith('UPDATE') && s.includes("interval '30 days'")) return { rows: [{ id: 'm' }] };
      if (s.startsWith('UPDATE')) return { rows: [] };
      return { rows: faellig.map((id) => ({ id })) };
    },
  };
}

test('verfallLauf Probe: markiert, löscht aber nichts', async () => {
  const p = pool();
  const e = await verfallLauf(p, 'probe');
  assert.equal(e.geloescht, 0);
  assert.deepEqual(e.faellig, ['id-1', 'id-2']);
  assert.equal(e.markiert, 1);
  assert.ok(!p.sql.some((s) => s.startsWith('DELETE')), 'Probe darf nicht löschen');
  assert.match(verfallProtokoll(e), /2 wären fällig \(Probe, nichts gelöscht\)/);
});

test('verfallLauf scharf: löscht nur Fällige; aus: fragt gar nicht', async () => {
  const p = pool();
  const e = await verfallLauf(p, 'scharf');
  assert.equal(e.geloescht, 2);
  assert.ok(p.sql.some((s) => s.startsWith('DELETE FROM brett_snapshots s WHERE ' + FAELLIG_SQL)));
  const leer = pool();
  assert.equal((await verfallLauf(leer, 'aus')).faellig.length, 0);
  assert.equal(leer.sql.length, 0);
});

test('Regeln: Vorlagen nie, ohne Klient 90 Tage, mit Klient nur nach Aktenschluss', () => {
  assert.equal(TAGE_OHNE_KLIENT, 90);
  assert.equal(TAGE_NACH_AKTENSCHLUSS, 30);
  assert.match(FAELLIG_SQL, /^s\.is_template = false AND/);
  assert.match(FAELLIG_SQL, /customer_id IS NULL AND s\.created_at <= now\(\) - interval '90 days'/);
  assert.match(FAELLIG_SQL, /customer_id IS NOT NULL AND s\.verfaellt_am IS NOT NULL AND s\.verfaellt_am <= now\(\)/);
  assert.match(VERFAELLT_AM_SQL, /WHEN s\.is_template THEN NULL/);
});

test('Akte: nur „abgeschlossen“ setzt das Datum, Wiederöffnen nimmt es zurück', async () => {
  const p = pool([]);
  await verfallLauf(p, 'probe');
  const setzen = p.sql.find((s) => s.includes("verfaellt_am = now() + interval '30 days'"))!;
  assert.match(setzen, /verfaellt_am IS NULL/);
  assert.match(setzen, /customer_status' = 'abgeschlossen'/);
  const zurueck = p.sql.find((s) => s.includes('SET verfaellt_am = NULL'))!;
  assert.match(zurueck, /NOT EXISTS/);
});

test('Übersicht liefert verfaellt_am', () => {
  const q = buildSnapshotListQuery({ savedOnly: true });
  assert.match(q.sql, /AS verfaellt_am/);
  assert.match(q.sql, /FROM brett_snapshots s/);
});
