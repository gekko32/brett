// brett/src/client/staende-verwaltung.ts
// F146 (Gerald 18.12.2026): gespeicherte Stände im Steuerpult verwalten.
// Übersicht über alle gespeicherten Aufstellungen (keine Vorlagen) mit
// Verfallsdatum, Mehrfach-Löschen und „Als Vorlage ablegen“ (anonymisiert).
// Die Anonymisierung macht der Server (Positivliste); hier werden nur die
// Ersatzbeschriftungen vorgeschlagen und von Gerald bestätigt.

import { t } from './i18n';
import { findeRolle } from './person-catalog';
import { rolleText } from './katalog-texte';

type Zeile = {
  id: string; name: string; customer_id: string | null; created_at: string;
  kopie_von: string | null; verfaellt_am: string | null;
};
type Filter = 'alle' | 'ohne' | 'mit' | 'faellig';

const BALD_TAGE = 14;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kinder: Array<Node | string | null | undefined>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kinder) if (c !== null && c !== undefined) e.append(c);
  return e;
}
const knopf = (text: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: cls, onclick }, text);
const datum = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '');
const liste = (v: unknown): any[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);

/** Fällt der Stand in die Filterauswahl? (exportiert für Tests) */
export function passtFilter(z: Pick<Zeile, 'customer_id' | 'verfaellt_am'>, f: Filter, jetzt = Date.now()): boolean {
  if (f === 'ohne') return !z.customer_id;
  if (f === 'mit') return !!z.customer_id;
  if (f === 'faellig') return !!z.verfaellt_am && new Date(z.verfaellt_am).getTime() - jetzt <= BALD_TAGE * 86400000;
  return true;
}

/** Vorschlag für die Ersatzbeschriftung einer Figur: Rolle, sonst „Person n“. */
export function ersatzBeschriftung(role: string | undefined, n: number): string {
  const r = role ? findeRolle(role) : null;
  return r ? rolleText(r.rolle) : t('sv.person').replace('{n}', String(n));
}

/**
 * Öffnet die Verwaltung als Überlagerung im Steuerpult-Fenster.
 * `klientNamen`: customer_id → Anzeigename; `geaendert` lädt die Liste im Pult neu.
 */
export function oeffneStaendeVerwaltung(klientNamen: Map<string, string>, geaendert: () => void): void {
  const huelle = h('div', { role: 'dialog', 'aria-modal': 'true', style: {
    position: 'fixed', inset: '0', zIndex: '50', background: 'var(--bg)', color: 'var(--fg)',
    overflow: 'auto', padding: '12px',
  } });
  const schliessen = () => { huelle.remove(); document.removeEventListener('keydown', esc); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') schliessen(); };
  document.addEventListener('keydown', esc);

  const inhalt = h('div');
  huelle.append(
    h('div', { class: 'reihe', style: { justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } },
      h('strong', {}, t('sv.title')), knopf('✕ ' + t('sv.close'), schliessen)),
    inhalt,
  );
  document.body.append(huelle);

  let zeilen: Zeile[] = [];
  let filter: Filter = 'alle';
  const gewaehlt = new Set<string>();
  const meldung = h('div', { class: 'klein', 'aria-live': 'polite' });

  const laden = async () => {
    try {
      const r = await fetch('/api/snapshots?gespeichert=true', { cache: 'no-store' });
      if (!r.ok) throw new Error();
      zeilen = await r.json();
    } catch { zeilen = []; meldung.textContent = '⚠ ' + t('sv.failed'); }
    for (const id of [...gewaehlt]) if (!zeilen.some(z => z.id === id)) gewaehlt.delete(id);
    zeigeUebersicht();
  };

  function zeigeUebersicht(): void {
    inhalt.innerHTML = '';
    const filterWahl = h('select', {},
      ...([['alle', 'sv.filterAll'], ['ohne', 'sv.filterNoClient'], ['mit', 'sv.filterClient'], ['faellig', 'sv.filterDue']] as Array<[Filter, string]>)
        .map(([v, k]) => h('option', { value: v, selected: v === filter }, t(k))));
    filterWahl.addEventListener('change', () => { filter = filterWahl.value as Filter; zeigeUebersicht(); });

    const sichtbar = zeilen.filter(z => passtFilter(z, filter));
    let bereit = false;
    const loeschen = knopf('🗑 ' + t('sv.deleteSelected'), async () => {
      const ids = sichtbar.filter(z => gewaehlt.has(z.id)).map(z => z.id);
      if (!ids.length) return;
      if (!bereit) {
        bereit = true; loeschen.classList.add('warn');
        loeschen.textContent = t('sv.deleteConfirm').replace('{n}', String(ids.length));
        return;
      }
      loeschen.disabled = true;
      try {
        const r = await fetch('/api/snapshots/loeschen', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) });
        if (!r.ok) throw new Error();
        const { geloescht } = await r.json();
        for (const id of ids) gewaehlt.delete(id);
        meldung.textContent = '✓ ' + t('sv.deleted').replace('{n}', String(geloescht));
        geaendert();
      } catch { meldung.textContent = '⚠ ' + t('sv.failed'); }
      await laden();
    }, '');

    const alleBox = h('input', { type: 'checkbox', 'aria-label': t('sv.selectAll') }) as HTMLInputElement;
    alleBox.checked = sichtbar.length > 0 && sichtbar.every(z => gewaehlt.has(z.id));
    alleBox.addEventListener('change', () => {
      for (const z of sichtbar) { if (alleBox.checked) gewaehlt.add(z.id); else gewaehlt.delete(z.id); }
      zeigeUebersicht();
    });

    const zelle = (...k: Array<Node | string>) => h('td', { style: { padding: '4px 6px', borderBottom: '1px solid var(--line)', verticalAlign: 'top' } }, ...k);
    const kopf = (text: string) => h('th', { style: { textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid var(--line)' } }, text);
    const tabelle = h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: '13px' } },
      h('thead', {}, h('tr', {}, h('th', {}, alleBox), kopf(t('sv.colName')), kopf(t('sv.colSaved')),
        kopf(t('sv.colClient')), kopf(t('sv.colExpires')), h('th', {}))),
      h('tbody', {}, ...sichtbar.map(z => {
        const box = h('input', { type: 'checkbox', 'aria-label': z.name }) as HTMLInputElement;
        box.checked = gewaehlt.has(z.id);
        box.addEventListener('change', () => { if (box.checked) gewaehlt.add(z.id); else gewaehlt.delete(z.id); zeigeUebersicht(); });
        const verfall = z.verfaellt_am ? datum(z.verfaellt_am) : (z.customer_id ? t('sv.expiresOpen') : '');
        return h('tr', {},
          zelle(box),
          zelle((z.kopie_von ? '↳ ' : '') + z.name),
          zelle(datum(z.created_at)),
          zelle(z.customer_id ? (klientNamen.get(z.customer_id) || '—') : ''),
          zelle(verfall),
          zelle(knopf(t('sv.asTemplate'), () => zeigeVorlage(z))),
        );
      })));

    const anzahl = sichtbar.filter(z => gewaehlt.has(z.id)).length;
    loeschen.disabled = anzahl === 0;
    inhalt.append(
      h('div', { class: 'reihe', style: { alignItems: 'center', gap: '8px', marginBottom: '6px' } },
        filterWahl, loeschen, h('span', { class: 'klein' }, t('sv.count').replace('{n}', String(sichtbar.length)))),
      meldung,
      sichtbar.length ? tabelle : h('div', { class: 'klein' }, t('sv.empty')),
      h('div', { class: 'klein', style: { marginTop: '8px' } }, t('sv.rules')),
    );
  }

  async function zeigeVorlage(z: Zeile): Promise<void> {
    inhalt.innerHTML = '';
    let state: any;
    try {
      const r = await fetch('/api/snapshots/' + z.id, { cache: 'no-store' });
      if (!r.ok) throw new Error();
      state = (await r.json()).state;
    } catch { meldung.textContent = '⚠ ' + t('sv.failed'); zeigeUebersicht(); return; }

    const name = h('input', { type: 'text', maxlength: '100', value: '' }) as HTMLInputElement;
    const gruppe = h('input', { type: 'text', maxlength: '50', value: t('sv.tplGroupDefault') }) as HTMLInputElement;
    const felder: Record<'figuren' | 'linien' | 'zonen' | 'anker', Map<string, HTMLInputElement>> = {
      figuren: new Map(), linien: new Map(), zonen: new Map(), anker: new Map() };

    const zeile = (bisher: string | undefined, eingabe: HTMLInputElement) => h('div', { class: 'reihe', style: { alignItems: 'center', flexWrap: 'nowrap', gap: '6px', margin: '2px 0' } },
      eingabe, h('span', { class: 'klein', style: { whiteSpace: 'nowrap' } }, bisher ? t('sv.tplBefore').replace('{label}', bisher) : ''));
    const abschnitt = (titel: string, art: keyof typeof felder, eintraege: any[], vorschlag: (e: any, n: number) => string) => {
      if (!eintraege.length) return null;
      return h('fieldset', { style: { border: '1px solid var(--line)', borderRadius: '8px', margin: '8px 0', padding: '6px 8px' } },
        h('legend', {}, titel),
        ...eintraege.map((e, i) => {
          const eingabe = h('input', { type: 'text', maxlength: '60', value: vorschlag(e, i + 1), placeholder: t('sv.tplEmpty') }) as HTMLInputElement;
          felder[art].set(e.id, eingabe);
          return zeile(typeof e.label === 'string' ? e.label : undefined, eingabe);
        }));
    };
    const figs = liste(state?.figures).filter((f: any) => f && typeof f.id === 'string' && !f.id.startsWith('__'));

    const fehler = h('div', { class: 'klein', 'aria-live': 'polite' });
    const ablegen = knopf('✓ ' + t('sv.tplSave'), async () => {
      const titel = name.value.trim();
      if (!titel) { fehler.textContent = '⚠ ' + t('sv.tplNameMissing'); name.focus(); return; }
      const beschriftungen: Record<string, Record<string, string>> = {};
      for (const [art, m] of Object.entries(felder)) {
        beschriftungen[art] = {};
        for (const [id, el] of m) beschriftungen[art][id] = el.value;
      }
      ablegen.disabled = true;
      try {
        const r = await fetch('/api/snapshots/' + z.id + '/als-vorlage', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: titel, kategorie: gruppe.value, beschriftungen }) });
        if (r.status === 409) { fehler.textContent = '⚠ ' + t('sv.tplLimit'); ablegen.disabled = false; return; }
        if (!r.ok) throw new Error();
        meldung.textContent = '✓ ' + t('sv.tplSaved').replace('{name}', titel);
        geaendert();
        zeigeUebersicht();
      } catch { fehler.textContent = '⚠ ' + t('sv.failed'); ablegen.disabled = false; }
    }, 'primaer');

    const teile: Array<Node | string | null> = [
      h('div', { style: { marginBottom: '6px' } }, h('strong', {}, t('sv.tplTitle')), ' – ', z.name),
      h('div', { class: 'klein' }, t('sv.tplHint')),
      h('label', { class: 'feld' }, t('sv.tplName'), name),
      h('label', { class: 'feld' }, t('sv.tplGroup'), gruppe),
      abschnitt(t('sv.tplFigures'), 'figuren', figs, (f, n) => ersatzBeschriftung(f.role, n)),
      abschnitt(t('sv.tplLines'), 'linien', liste(state?.lines), () => ''),
      abschnitt(t('sv.tplZones'), 'zonen', liste(state?.zones), () => ''),
      abschnitt(t('sv.tplAnchors'), 'anker', liste(state?.anchors), () => ''),
      figs.length ? null : h('div', { class: 'klein' }, t('sv.tplNoFigures')),
      fehler,
      h('div', { class: 'reihe', style: { gap: '8px', marginTop: '8px' } }, ablegen, knopf(t('sv.back'), zeigeUebersicht)),
    ];
    for (const teil of teile) if (teil) inhalt.append(teil);
    name.focus();
  }

  inhalt.append(h('div', { class: 'klein' }, '…'));
  void laden();
}
