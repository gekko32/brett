-- F146 (18.12.2026): Verfall gespeicherter Stände.
-- verfaellt_am wird nur für Stände mit Klient gesetzt, sobald die Akte
-- „abgeschlossen“ ist (jetzt + 30 Tage), siehe src/server/staende-pflege.ts.
-- Idempotent (läuft bei jedem Start).
DO $$
BEGIN
  IF to_regclass('public.brett_snapshots') IS NOT NULL THEN
    ALTER TABLE brett_snapshots ADD COLUMN IF NOT EXISTS verfaellt_am TIMESTAMPTZ;
  END IF;
END $$;
