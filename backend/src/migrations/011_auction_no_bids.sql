DO $$
DECLARE r record;
BEGIN
  -- drop the old status CHECK constraint
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'chit_auctions'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE chit_auctions DROP CONSTRAINT %I', r.conname);
  END LOOP;

  -- drop the old UNIQUE (chit_group_id, month_number)
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'chit_auctions'::regclass AND contype = 'u'
      AND pg_get_constraintdef(oid) ILIKE '%chit_group_id, month_number%'
  LOOP
    EXECUTE format('ALTER TABLE chit_auctions DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE chit_auctions ADD CONSTRAINT chit_auctions_status_check
  CHECK (status IN ('SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED', 'NO_BIDS'));

-- one real auction per group and month; a NO_BIDS round doesn't block a retry
CREATE UNIQUE INDEX IF NOT EXISTS uq_auction_group_month_active
  ON chit_auctions (chit_group_id, month_number) WHERE status <> 'NO_BIDS';