-- Sarthak Singapore Group: 1000 leads/month, billing cycle starts 23rd of each month.
UPDATE clients
SET
  lead_credit_limit = 1000,
  billing_cycle_start = '2026-06-23',
  plan_revenue_inr = 100000,
  lead_credits_used = (
    SELECT COUNT(*)::int
    FROM leads
    WHERE client_id = '370d4053-be24-4368-8f8b-68d8d9da4b03'
      AND created_at >= '2026-06-22T18:30:00+00'
  )
WHERE id = '370d4053-be24-4368-8f8b-68d8d9da4b03';
