CREATE TABLE IF NOT EXISTS publish_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL CHECK (platform IN ('youtube', 'instagram', 'facebook')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'published', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts > 0),
  idempotency_key text NOT NULL UNIQUE,
  external_post_id text,
  error_message text,
  next_retry_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_publish_jobs_retryable
  ON publish_jobs (next_retry_at)
  WHERE status IN ('pending', 'failed');
