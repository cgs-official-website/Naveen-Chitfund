-- Migration 011: surety workflow hardening
--  1. Winner's bank details are saved WITH the surety submission
--     (previously typed on the phone but never sent to the server).
--  2. Remove duplicate surety rows (one subscription must have ONE surety).
--  3. Add a UNIQUE constraint so duplicates can never be created again.

ALTER TABLE sureties ADD COLUMN IF NOT EXISTS bank_account_number   TEXT;
ALTER TABLE sureties ADD COLUMN IF NOT EXISTS bank_ifsc             TEXT;
ALTER TABLE sureties ADD COLUMN IF NOT EXISTS bank_beneficiary_name TEXT;
ALTER TABLE sureties ADD COLUMN IF NOT EXISTS submitted_at          TIMESTAMPTZ;

-- Decide which row to keep for every subscription: the most advanced status wins,
-- then the oldest row.
DROP TABLE IF EXISTS _surety_dups;
CREATE TEMP TABLE _surety_dups AS
SELECT id, keep_id
FROM (
  SELECT id,
         FIRST_VALUE(id) OVER (
           PARTITION BY subscription_id
           ORDER BY CASE status
                      WHEN 'APPROVED'  THEN 0
                      WHEN 'SUBMITTED' THEN 1
                      WHEN 'REJECTED'  THEN 2
                      ELSE 3
                    END,
                    created_at ASC,
                    id ASC
         ) AS keep_id
  FROM sureties
) r
WHERE id <> keep_id;

-- Re-point child records to the surety we keep, then delete the duplicates.
UPDATE guarantors           g SET surety_id = d.keep_id FROM _surety_dups d WHERE g.surety_id = d.id;
UPDATE guarantor_documents  x SET surety_id = d.keep_id FROM _surety_dups d WHERE x.surety_id = d.id;
UPDATE disbursals           b SET surety_id = d.keep_id FROM _surety_dups d WHERE b.surety_id = d.id;
DELETE FROM sureties WHERE id IN (SELECT id FROM _surety_dups);
DROP TABLE IF EXISTS _surety_dups;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_sureties_subscription ON sureties(subscription_id);
