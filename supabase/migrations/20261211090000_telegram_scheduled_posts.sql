-- ==============================================================================
-- Migration: 20261211090000_telegram_scheduled_posts.sql
-- Purpose:
--   1. Create `public.telegram_scheduled_posts` for Reseller Telegram auto-posting
--      and scheduled delivery queue + history.
--   2. Add partial & composite indexes, updated_at trigger, and RLS policies.
--   3. Add atomic `public.claim_due_telegram_posts` RPC using FOR UPDATE SKIP LOCKED.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.telegram_scheduled_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_id uuid NOT NULL REFERENCES public.resellers(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  content_id uuid NOT NULL REFERENCES public.contents(id) ON DELETE CASCADE,
  target_channel_id text,
  media_mode text NOT NULL DEFAULT 'auto'
    CHECK (media_mode IN ('auto', 'video', 'photo', 'text')),
  media_url text,
  custom_caption text,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'processing', 'sent', 'failed', 'cancelled')),
  delivery_type text
    CHECK (delivery_type IN ('video', 'photo', 'text')),
  telegram_message_id bigint,
  resolved_channel_id text,
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  max_retries integer NOT NULL DEFAULT 3 CHECK (max_retries BETWEEN 1 AND 5),
  last_error text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Partial index for high-frequency cron polling of due posts
CREATE INDEX IF NOT EXISTS idx_telegram_scheduled_posts_due
  ON public.telegram_scheduled_posts (scheduled_at ASC)
  WHERE status = 'scheduled';

-- Composite index for reseller schedule listing & history
CREATE INDEX IF NOT EXISTS idx_telegram_scheduled_posts_reseller_created
  ON public.telegram_scheduled_posts (reseller_id, created_at DESC);

-- Foreign key indexes for campaign and content lookups
CREATE INDEX IF NOT EXISTS idx_telegram_scheduled_posts_campaign_id
  ON public.telegram_scheduled_posts (campaign_id);

CREATE INDEX IF NOT EXISTS idx_telegram_scheduled_posts_content_id
  ON public.telegram_scheduled_posts (content_id);

CREATE INDEX IF NOT EXISTS idx_telegram_scheduled_posts_product_id
  ON public.telegram_scheduled_posts (product_id);

-- Automatic updated_at maintenance
CREATE OR REPLACE FUNCTION public.set_telegram_scheduled_posts_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_telegram_scheduled_posts_updated_at ON public.telegram_scheduled_posts;
CREATE TRIGGER trg_telegram_scheduled_posts_updated_at
  BEFORE UPDATE ON public.telegram_scheduled_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_telegram_scheduled_posts_updated_at();

-- Atomic worker claim RPC for cron runner
CREATE OR REPLACE FUNCTION public.claim_due_telegram_posts(p_limit integer DEFAULT 10)
RETURNS SETOF public.telegram_scheduled_posts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT t.id
    FROM public.telegram_scheduled_posts AS t
    WHERE t.status = 'scheduled'
      AND t.scheduled_at <= now()
    ORDER BY t.scheduled_at ASC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.telegram_scheduled_posts AS target
  SET status = 'processing',
      updated_at = now()
  FROM due
  WHERE target.id = due.id
  RETURNING target.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_due_telegram_posts(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_telegram_posts(integer) TO service_role;

-- Row-Level Security & Grants
ALTER TABLE public.telegram_scheduled_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Resellers select own telegram scheduled posts" ON public.telegram_scheduled_posts;
CREATE POLICY "Resellers select own telegram scheduled posts"
  ON public.telegram_scheduled_posts
  FOR SELECT TO authenticated
  USING (reseller_id = (select auth.uid()));

DROP POLICY IF EXISTS "Resellers insert own telegram scheduled posts" ON public.telegram_scheduled_posts;
CREATE POLICY "Resellers insert own telegram scheduled posts"
  ON public.telegram_scheduled_posts
  FOR INSERT TO authenticated
  WITH CHECK (reseller_id = (select auth.uid()));

DROP POLICY IF EXISTS "Resellers update own telegram scheduled posts" ON public.telegram_scheduled_posts;
CREATE POLICY "Resellers update own telegram scheduled posts"
  ON public.telegram_scheduled_posts
  FOR UPDATE TO authenticated
  USING (reseller_id = (select auth.uid()))
  WITH CHECK (reseller_id = (select auth.uid()));

DROP POLICY IF EXISTS "Resellers delete own telegram scheduled posts" ON public.telegram_scheduled_posts;
CREATE POLICY "Resellers delete own telegram scheduled posts"
  ON public.telegram_scheduled_posts
  FOR DELETE TO authenticated
  USING (reseller_id = (select auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.telegram_scheduled_posts TO authenticated;
GRANT ALL ON TABLE public.telegram_scheduled_posts TO service_role;
