-- Contract revenue for lead-credit packages (e.g. SSP: 200 credits @ ₹20,000)
ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS plan_revenue_inr integer;

COMMENT ON COLUMN public.clients.plan_revenue_inr IS 'Client contract price in INR for the lead-credit package (billing cycle).';

UPDATE public.clients
SET
  lead_credit_limit = 200,
  plan_revenue_inr = 20000
WHERE id = '370d4053-be24-4368-8f8b-68d8d9da4b03';

UPDATE public.clients
SET plan_revenue_inr = COALESCE(plan_revenue_inr, lead_credit_limit * 100)
WHERE plan_revenue_inr IS NULL AND lead_credit_limit IS NOT NULL;
