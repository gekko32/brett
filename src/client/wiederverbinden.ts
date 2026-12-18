// brett/src/client/wiederverbinden.ts
// F143 (18.12.2026): Wiederverbinden mit Bremse.
//
// Vorher baute das Brett (Spielfeld, Steuerpult, Genogramm) die Live-Verbindung
// nach jedem Abbruch alle 2-3 s neu auf, ohne Ende. War die Anmeldung beim
// Pförtner (oauth2-proxy) abgelaufen, löste jeder Versuch dort einen vergeblichen
// Verlängerungsversuch bei Pocket ID aus (beobachtet: ~2 h lang alle 2-6 s).
//
// Jetzt: (1) Wartezeit wächst bis 30 s, (2) vor jedem neuen Versuch wird geprüft,
// ob der Pförtner noch durchlässt. Wenn nicht: aufhören, Hinweis mit
// "Neu anmelden" zeigen. Kein DOM-Zugriff beim Import (testbar unter Node).

const START_MS = 2000;
const MAX_MS = 30000;

/** Wartezeit vor Versuch Nr. `versuch` (0, 1, 2, ...): 2 s, 4 s, 8 s, 16 s, 30 s, 30 s, ... */
export function wartezeit(versuch: number): number {
  const n = Math.max(0, Math.floor(versuch));
  return Math.min(MAX_MS, START_MS * 2 ** Math.min(n, 10));
}

export type Antwort = { type: string; status: number };

/**
 * Prüfpunkt des Pförtners selbst: oauth2-proxy beantwortet /oauth2/auth mit
 * 202 (angemeldet) oder 401 (nicht angemeldet). /auth/me taugt dafür NICHT,
 * weil es am Pförtner freigeschaltet ist (skip-auth-route). Ohne Pförtner
 * (lokal) gibt es den Pfad nicht -> 404 -> gilt nicht als abgemeldet.
 * Eine Weiterleitung (opaqueredirect) wird vorsichtshalber auch als Sperre gewertet.
 */
export const PRUEFPFAD = '/oauth2/auth';

export function pfoertnerSperrt(r: Antwort): boolean {
  return r.type === 'opaqueredirect' || r.status === 401 || r.status === 403;
}

/**
 * true  = Pförtner lässt nicht mehr durch (abgemeldet).
 * false = durchgelassen oder unklar (z. B. Netz weg) -> normal weiter versuchen.
 */
export async function pfoertnerAbgemeldet(
  holen: (url: string, init: RequestInit) => Promise<Antwort> = (u, i) => fetch(u, i),
): Promise<boolean> {
  try {
    const r = await holen(PRUEFPFAD, { cache: 'no-store', redirect: 'manual', credentials: 'same-origin' });
    return pfoertnerSperrt(r);
  } catch {
    return false;
  }
}

/** Seite neu laden: Der Pförtner schickt dann zur Anmeldung und danach zurück. */
export function neuAnmelden(): void {
  location.reload();
}

/**
 * Bleibender Hinweis oben auf der Seite mit Knopf "Neu anmelden".
 * Nur einmal anlegen; Texte kommen vom Aufrufer (Sprachdateien).
 */
export function zeigeAbgemeldetHinweis(text: string, knopf: string, doc: Document = document): void {
  if (doc.getElementById('brett-abgemeldet')) return;
  const box = doc.createElement('div');
  box.id = 'brett-abgemeldet';
  box.setAttribute('role', 'alert');
  Object.assign(box.style, {
    position: 'fixed', top: '0', left: '0', right: '0', zIndex: '10000',
    display: 'flex', gap: '12px', alignItems: 'center', justifyContent: 'center',
    padding: '10px 16px', background: '#7a1f1f', color: '#fff',
    font: '15px/1.4 system-ui, sans-serif',
  });
  const span = doc.createElement('span');
  span.textContent = text;
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.textContent = knopf;
  Object.assign(btn.style, {
    padding: '6px 12px', border: '0', borderRadius: '4px',
    background: '#fff', color: '#7a1f1f', fontWeight: '600', cursor: 'pointer',
  });
  btn.addEventListener('click', neuAnmelden);
  box.appendChild(span);
  box.appendChild(btn);
  doc.body.appendChild(box);
}
