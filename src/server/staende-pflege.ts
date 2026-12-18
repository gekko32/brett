// brett/src/server/staende-pflege.ts
// F146 (18.12.2026): Gespeicherte Stände verwalten – Verfall und anonyme Vorlagen.
// Spezifikation: technik/hetzner/SPEZ-F146-BRETT-STAENDE-VERWALTEN.md
//
// Verfall:
//   - Stand ohne Klient: 90 Tage nach dem Speichern.
//   - Stand mit Klient: solange die Akte offen ist. Steht sie auf „abgeschlossen“,
//     trägt der Lauf einmal verfaellt_am = jetzt + 30 Tage ein; wird sie wieder
//     geöffnet, verschwindet das Datum. (Wird der Kunde gelöscht, löscht die
//     Datenbank seine Stände ohnehin mit, siehe 008_klienten.sql.)
//   - Vorlagen (is_template) verfallen nie.
//   - Schalter BRETT_STAENDE_VERFALL: probe (Standard, nur protokollieren) | scharf | aus.
//   - Protokoll ohne Inhalt: nur Anzahl und IDs.

export const TAGE_OHNE_KLIENT = 90;
export const TAGE_NACH_AKTENSCHLUSS = 30;

type Pool = { query: (sql: string, args?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

export type VerfallModus = 'probe' | 'scharf' | 'aus';
export function verfallModus(env: NodeJS.ProcessEnv = process.env): VerfallModus {
  const w = (env.BRETT_STAENDE_VERFALL || '').trim().toLowerCase();
  return w === 'scharf' || w === 'aus' ? w : 'probe';
}

// Akte geschlossen: Status „abgeschlossen“. to_jsonb, damit es auch ohne die Spalte läuft.
const AKTE_ZU = `EXISTS (SELECT 1 FROM customers c
                    WHERE c.id = s.customer_id
                      AND to_jsonb(c)->>'customer_status' = 'abgeschlossen')`;

/** Bedingung „fällig“ (für Löschen und Probe gleich). */
export const FAELLIG_SQL = `s.is_template = false AND (
     (s.customer_id IS NULL AND s.created_at <= now() - interval '${TAGE_OHNE_KLIENT} days')
  OR (s.customer_id IS NOT NULL AND s.verfaellt_am IS NOT NULL AND s.verfaellt_am <= now()))`;

/** Anzeige „verfällt am“ in der Übersicht. */
export const VERFAELLT_AM_SQL = `CASE WHEN s.is_template THEN NULL
       WHEN s.customer_id IS NULL THEN s.created_at + interval '${TAGE_OHNE_KLIENT} days'
       ELSE s.verfaellt_am END`;

export async function verfallLauf(pool: Pool, modus: VerfallModus = verfallModus()): Promise<{ modus: VerfallModus; markiert: number; zurueck: number; faellig: string[]; geloescht: number }> {
  const ergebnis = { modus, markiert: 0, zurueck: 0, faellig: [] as string[], geloescht: 0 };
  if (modus === 'aus') return ergebnis;
  const hatKunden = (await pool.query(`SELECT to_regclass('public.customers') IS NOT NULL AS da`)).rows[0]?.da === true;
  if (hatKunden) {
    // Verfallsdatum setzen bzw. zurücknehmen ist in beiden Modi unschädlich und
    // macht „verfällt am“ im Steuerpult sichtbar.
    const m = await pool.query(
      `UPDATE brett_snapshots s SET verfaellt_am = now() + interval '${TAGE_NACH_AKTENSCHLUSS} days'
        WHERE s.is_template = false AND s.customer_id IS NOT NULL AND s.verfaellt_am IS NULL AND ${AKTE_ZU}
        RETURNING s.id`);
    ergebnis.markiert = m.rows.length;
    const z = await pool.query(
      `UPDATE brett_snapshots s SET verfaellt_am = NULL
        WHERE s.customer_id IS NOT NULL AND s.verfaellt_am IS NOT NULL AND NOT ${AKTE_ZU}
        RETURNING s.id`);
    ergebnis.zurueck = z.rows.length;
  }
  if (modus === 'scharf') {
    const d = await pool.query(`DELETE FROM brett_snapshots s WHERE ${FAELLIG_SQL} RETURNING s.id`);
    ergebnis.faellig = d.rows.map((r: any) => r.id);
    ergebnis.geloescht = d.rows.length;
  } else {
    const p = await pool.query(`SELECT s.id FROM brett_snapshots s WHERE ${FAELLIG_SQL}`);
    ergebnis.faellig = p.rows.map((r: any) => r.id);
  }
  return ergebnis;
}

export function verfallProtokoll(e: Awaited<ReturnType<typeof verfallLauf>>): string {
  if (e.modus === 'aus') return '[staende] Verfall aus';
  const teil = e.modus === 'scharf'
    ? `${e.geloescht} gelöscht`
    : `${e.faellig.length} wären fällig (Probe, nichts gelöscht)`;
  return `[staende] Verfall ${e.modus}: ${teil}; Akte geschlossen markiert ${e.markiert}, zurückgenommen ${e.zurueck}` +
    (e.faellig.length ? `; IDs ${e.faellig.join(',')}` : '');
}

/** Täglicher Lauf: beim Start (nach kurzer Pause) und dann alle 24 h. */
export function starteVerfall(holePool: () => Pool, env: NodeJS.ProcessEnv = process.env): void {
  if (verfallModus(env) === 'aus') { console.log('[staende] Verfall aus'); return; }
  const lauf = async () => {
    try { console.log(verfallProtokoll(await verfallLauf(holePool(), verfallModus(env)))); }
    catch (err) { console.warn('[staende] Verfall fehlgeschlagen:', (err as Error).message); }
  };
  setTimeout(lauf, 60_000).unref?.();
  setInterval(lauf, 24 * 3600_000).unref?.();
}

// ── Anonyme Vorlage ──────────────────────────────────────────────────────────

export type Beschriftungen = {
  figuren?: Record<string, unknown>;
  linien?: Record<string, unknown>;
  zonen?: Record<string, unknown>;
  anker?: Record<string, unknown>;
};

const text = (v: unknown, max = 60): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\s+/g, ' ').trim().slice(0, max);
  return s || undefined;
};
function nimm<T extends Record<string, any>>(quelle: any, felder: string[]): T {
  const ziel: Record<string, any> = {};
  if (!quelle || typeof quelle !== 'object') return ziel as T;
  for (const f of felder) if (quelle[f] !== undefined) ziel[f] = quelle[f];
  return ziel as T;
}
const liste = (v: unknown): any[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);

/**
 * Baut aus einem gespeicherten Stand eine anonyme Vorlage. Positivliste: Was hier
 * nicht steht, fällt weg (Notizen, Besitzer, Klient, Sitzung, Rollen, Teilnehmer,
 * Sitzungsnotiz …). Beschriftungen kommen ausschließlich aus `beschriftungen`;
 * Figuren ohne Angabe heißen „Person n“, Linien/Zonen/Anker ohne Angabe bleiben leer.
 */
export function anonymisiereStand(state: any, beschriftungen: Beschriftungen = {}): any {
  const b = beschriftungen || {};
  let n = 0;
  const figures = liste(state?.figures)
    .filter((f: any) => f && typeof f.id === 'string' && !f.id.startsWith('__'))
    .map((f: any) => {
      const g = nimm<any>(f, ['id', 'x', 'z', 'facingY', 'color', 'scale', 'preset', 'boneOverrides', 'figureType', 'opacity', 'role']);
      g.appearance = nimm(f.appearance, ['color', 'face', 'body', 'accessories']);
      n += 1;
      g.label = text(b.figuren?.[f.id]) ?? `Person ${n}`;
      return g;
    });
  const lines = liste(state?.lines).filter((l: any) => l && typeof l.id === 'string').map((l: any) => {
    const g = nimm<any>(l, ['id', 'fromId', 'toId', 'lineType', 'art', 'struktur']);
    const t = text(b.linien?.[l.id]); if (t) g.label = t;
    return g;
  });
  const zones = liste(state?.zones).filter((z: any) => z && typeof z.id === 'string').map((z: any) => {
    const g = nimm<any>(z, ['id', 'x', 'z', 'shape', 'width', 'height', 'radius', 'color', 'opacity', 'variant']);
    const t = text(b.zonen?.[z.id]); if (t) g.label = t;
    return g;
  });
  const anchors = liste(state?.anchors).filter((a: any) => a && typeof a.id === 'string').map((a: any) => {
    const g = nimm<any>(a, ['id', 'x', 'z', 'color']);
    const t = text(b.anker?.[a.id]); if (t) g.label = t;
    return g;
  });
  const optik = nimm(state?.optik, ['floor', 'sky', 'lightMood', 'figuren']);
  const moebel = liste(state?.moebel).map((m: any) => nimm(m, ['id', 'art', 'x', 'z', 'facingY', 'laenge']));
  return { figures, lines, zones, anchors, optik, moebel };
}

/** Prüft die Kennungen einer Mehrfachauswahl (nur UUIDs, höchstens 200, ohne Doppelte). */
export function pruefeIds(v: unknown, istUuid: (s: string) => boolean): string[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 200) return null;
  if (!v.every((x) => typeof x === 'string' && istUuid(x))) return null;
  return [...new Set(v as string[])];
}
