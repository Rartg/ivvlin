-- Per-project YouTube intro / tour videos for Vaani WhatsApp replies
ALTER TABLE projects ADD COLUMN IF NOT EXISTS video_url text;

UPDATE projects SET video_url = 'https://youtu.be/-6t81PuwAYw?si=d4PDHB8OQFEd_Qqc'
WHERE name = 'singapore-miracle';

UPDATE projects SET video_url = 'https://youtu.be/vuPRnuMkPfw?si=6gIqdS2_LolCYZFa'
WHERE name = 'singapore-marina';

UPDATE projects SET video_url = 'https://youtu.be/NKRHTXwnvC0?si=nT6FuVwByhSSiOvT'
WHERE name = 'singapore-one-street';

UPDATE projects SET video_url = 'https://youtu.be/SlyFH5_Ywa8?si=u2K7VvS0wOj6XprC'
WHERE name = 'the-grand-virasat';

UPDATE projects SET video_url = 'https://youtu.be/HVzU7ZxuI4M?si=J9hZ3cdZGl3vRFil'
WHERE name = 'oracle-city';
