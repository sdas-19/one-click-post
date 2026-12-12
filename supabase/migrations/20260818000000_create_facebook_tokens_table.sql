CREATE TABLE IF NOT EXISTS facebook_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  access_token text NOT NULL,
  page_id text NOT NULL DEFAULT '',
  page_name text NOT NULL DEFAULT '',
  token_type text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE facebook_tokens ENABLE ROW LEVEL SECURITY;
