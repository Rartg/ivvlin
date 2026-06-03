-- Reschedule audit trail for site visits (dashboard + Vaani).
ALTER TABLE site_visits
  ADD COLUMN IF NOT EXISTS reschedule_history jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN site_visits.reschedule_history IS
  'Array of {from,to,at,source} ISO timestamps for each reschedule event';
