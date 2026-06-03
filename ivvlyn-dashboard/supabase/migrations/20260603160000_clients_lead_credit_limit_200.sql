-- Default monthly lead credits: 200 per client (was 500 for early tenants).
ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS lead_credit_limit integer;

UPDATE clients
SET lead_credit_limit = 200
WHERE lead_credit_limit IS NULL OR lead_credit_limit = 500;

COMMENT ON COLUMN clients.lead_credit_limit IS 'Monthly lead credits included in plan (resets each billing cycle)';
