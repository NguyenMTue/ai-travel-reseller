-- ==============================================================================
-- Migration: 20261127101500_sync_campaign_cta_keyword_and_vietnamese_diacritics.sql
-- Purpose:
--   1. Bổ sung cột `cta_keyword` cho bảng `public.campaigns` để đồng bộ Keyword Trigger
--      giữa Audio TTS và nút bấm trên End-Card (ví dụ: BANA, NHS, CLC, VIN, SONGHAN).
--   2. Chuẩn hóa dấu tiếng Việt cho dữ liệu sản phẩm và chiến dịch ("Bà Nà Hills" thay vì "Ba Na Hills").
--   3. Cập nhật RPC `get_top_resellers_for_merchant` bao gồm đầy đủ các chỉ số tương tác TikTok.
-- ==============================================================================

-- 1. Thêm cột cta_keyword vào bảng public.campaigns
ALTER TABLE public.campaigns
  ADD COLUMN IF NOT EXISTS cta_keyword text;

COMMENT ON COLUMN public.campaigns.cta_keyword IS 'Từ khóa kêu gọi bình luận (Keyword Trigger) đồng bộ 100% giữa Audio TTS và nút CTA trên End-Card (VD: BANA, NHS, CLC)';

-- 2. Chuẩn hóa dấu tiếng Việt chuẩn cho tên sản phẩm & chiến dịch trên Cloud DB
UPDATE public.products
SET
  name = regexp_replace(name, 'Ba Na Hills', 'Bà Nà Hills', 'gi'),
  description = regexp_replace(description, 'Ba Na Hills', 'Bà Nà Hills', 'gi')
WHERE name ILIKE '%Ba Na Hills%' OR description ILIKE '%Ba Na Hills%';

UPDATE public.campaigns
SET
  name = regexp_replace(name, 'Ba Na Hills', 'Bà Nà Hills', 'gi')
WHERE name ILIKE '%Ba Na Hills%';

-- 3. Gán cta_keyword chuẩn cho các chiến dịch hiện có
UPDATE public.campaigns
SET cta_keyword = CASE
  WHEN (name || ' ' || COALESCE(target_location, '')) ILIKE '%Bà Nà%' OR (name || ' ' || COALESCE(target_location, '')) ILIKE '%Ba Na%' THEN 'BANA'
  WHEN (name || ' ' || COALESCE(target_location, '')) ILIKE '%Ngũ Hành Sơn%' OR (name || ' ' || COALESCE(target_location, '')) ILIKE '%Huyền Không%' THEN 'NHS'
  WHEN (name || ' ' || COALESCE(target_location, '')) ILIKE '%Cù Lao Chàm%' THEN 'CLC'
  WHEN (name || ' ' || COALESCE(target_location, '')) ILIKE '%VinWonders%' THEN 'VIN'
  WHEN (name || ' ' || COALESCE(target_location, '')) ILIKE '%Sông Hàn%' OR (name || ' ' || COALESCE(target_location, '')) ILIKE '%Cầu Rồng%' THEN 'SONGHAN'
  WHEN (name || ' ' || COALESCE(target_location, '')) ILIKE '%Hội An%' THEN 'HOIAN'
  ELSE COALESCE(cta_keyword, 'TOUR')
END
WHERE cta_keyword IS NULL OR cta_keyword = '' OR cta_keyword = 'TOUR';

-- 4. Đồng bộ Stored Procedure RPC get_top_resellers_for_merchant mới nhất lên Cloud
CREATE OR REPLACE FUNCTION public.get_top_resellers_for_merchant(
  p_merchant_id uuid,
  p_max_commission_rate numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
  v_resellers jsonb := '[]'::jsonb;
  v_total_count integer := 0;
BEGIN
  WITH reseller_stats AS (
    SELECT
      r.id AS reseller_id,
      r.name AS reseller_name,
      r.email,
      r.phone,
      COALESCE(r.commission_rate, 10.0) AS commission_rate,
      COALESCE(SUM(al.clicks_count), 0)::bigint AS total_clicks,
      COALESCE(
        (SELECT COUNT(o.id)
         FROM public.orders o
         WHERE o.reseller_id = r.id
           AND (p_merchant_id IS NULL OR o.merchant_id = p_merchant_id)
           AND o.status IN ('confirmed', 'paid', 'completed')),
        0
      )::bigint AS total_orders,
      COALESCE(
        (SELECT SUM(o.amount)
         FROM public.orders o
         WHERE o.reseller_id = r.id
           AND (p_merchant_id IS NULL OR o.merchant_id = p_merchant_id)
           AND o.status IN ('confirmed', 'paid', 'completed')),
        0
      )::numeric AS total_gmv,
      COALESCE(
        (SELECT SUM(c.net_amount)
         FROM public.commissions c
         WHERE c.reseller_id = r.id
           AND (p_merchant_id IS NULL OR c.merchant_id = p_merchant_id)
           AND c.status IN ('confirmed', 'paid')),
        0
      )::numeric AS total_commission_paid,
      COALESCE(
        (SELECT SUM(tp.views_count)
         FROM public.reseller_tiktok_posts tp
         WHERE tp.reseller_id = r.id),
        0
      )::bigint AS total_views,
      COALESCE(
        (SELECT SUM(tp.likes_count)
         FROM public.reseller_tiktok_posts tp
         WHERE tp.reseller_id = r.id),
        0
      )::bigint AS total_likes,
      COALESCE(
        (SELECT SUM(tp.comments_count)
         FROM public.reseller_tiktok_posts tp
         WHERE tp.reseller_id = r.id),
        0
      )::bigint AS total_comments,
      COALESCE(
        (SELECT SUM(tp.shares_count)
         FROM public.reseller_tiktok_posts tp
         WHERE tp.reseller_id = r.id),
        0
      )::bigint AS total_shares,
      COALESCE(
        (SELECT SUM(tp.engagement_score)
         FROM public.reseller_tiktok_posts tp
         WHERE tp.reseller_id = r.id),
        0
      )::numeric AS total_engagement_score,
      COALESCE(
        (SELECT COUNT(tp.id)
         FROM public.reseller_tiktok_posts tp
         WHERE tp.reseller_id = r.id),
        0
      )::bigint AS verified_videos_count,
      COALESCE(
        (SELECT SUM(sa.followers)
         FROM public.social_accounts sa
         WHERE sa.reseller_id = r.id),
        0
      )::bigint AS total_followers,
      COALESCE(
        (SELECT jsonb_agg(
           jsonb_build_object(
             'platform', sa.platform,
             'username', sa.username,
             'followers', sa.followers,
             'average_views', sa.average_views
           )
         )
         FROM public.social_accounts sa
         WHERE sa.reseller_id = r.id),
        '[]'::jsonb
      ) AS social_channels
    FROM public.resellers r
    LEFT JOIN public.affiliate_links al 
      ON al.reseller_id = r.id
      AND (
        p_merchant_id IS NULL 
        OR al.campaign_id IN (SELECT id FROM public.campaigns WHERE merchant_id = p_merchant_id)
      )
    WHERE r.status = 'active'
      AND (p_max_commission_rate IS NULL OR r.commission_rate <= p_max_commission_rate)
    GROUP BY r.id, r.name, r.email, r.phone, r.commission_rate
  )
  SELECT
    COUNT(*),
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'reseller_id', rs.reseller_id,
          'reseller_name', rs.reseller_name,
          'email', rs.email,
          'phone', rs.phone,
          'commission_rate', rs.commission_rate,
          'total_clicks', rs.total_clicks,
          'total_orders', rs.total_orders,
          'total_gmv', rs.total_gmv,
          'total_commission_paid', rs.total_commission_paid,
          'total_views', rs.total_views,
          'total_likes', rs.total_likes,
          'total_comments', rs.total_comments,
          'total_shares', rs.total_shares,
          'total_engagement_score', rs.total_engagement_score,
          'verified_videos_count', rs.verified_videos_count,
          'conversion_rate', CASE 
            WHEN rs.total_clicks > 0 THEN ROUND((rs.total_orders::numeric / rs.total_clicks::numeric) * 100, 2)
            ELSE 0 
          END,
          'total_followers', rs.total_followers,
          'social_channels', rs.social_channels
        )
        ORDER BY rs.total_orders DESC, rs.total_engagement_score DESC, rs.total_gmv DESC, rs.reseller_name ASC
      ),
      '[]'::jsonb
    )
  INTO
    v_total_count,
    v_resellers
  FROM reseller_stats rs;

  v_result := jsonb_build_object(
    'success', true,
    'merchant_id', p_merchant_id,
    'max_commission_rate', p_max_commission_rate,
    'total_count', v_total_count,
    'resellers', v_resellers
  );

  RETURN v_result;
END;
$$;
