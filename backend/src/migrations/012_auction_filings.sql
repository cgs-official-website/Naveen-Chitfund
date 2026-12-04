-- Records that the Form XIV minutes of an auction were actually filed with the
-- Registrar of Chits. A filed auction never shows "Filing Overdue" in the 48-hour tracker.
CREATE TABLE IF NOT EXISTS auction_filings (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id        UUID NOT NULL UNIQUE REFERENCES chit_auctions(id) ON DELETE CASCADE,
  form_type         TEXT NOT NULL DEFAULT 'FORM_XIV',
  filing_reference  TEXT,                 -- acknowledgement / receipt number from the Registrar (optional)
  filed_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  filed_by          UUID REFERENCES super_admins(id) ON DELETE SET NULL,
  filed_by_name     TEXT,
  remarks           TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auction_filings_filed_at ON auction_filings(filed_at DESC);
