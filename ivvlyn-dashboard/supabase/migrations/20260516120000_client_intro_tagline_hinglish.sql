-- Optional Hinglish pitch clause for Vaani WhatsApp intros (middle part after em dash).
-- Example: "Bhopal ka sabse premium gated community, 9 acres in Bawadiya Kalan"
alter table public.clients
  add column if not exists intro_tagline_hinglish text;

comment on column public.clients.intro_tagline_hinglish is
  'Hinglish clause after brand in first message: used as "... I am Vaani from {business_name} — {this}."';
