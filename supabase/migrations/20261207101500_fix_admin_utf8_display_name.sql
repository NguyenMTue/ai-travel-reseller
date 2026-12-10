-- ==============================================================================
-- MIGRATION: 20261207101500_fix_admin_utf8_display_name.sql
-- BUG-05: Sửa lỗi mã hóa UTF-8 tên Admin trong public.admins và auth.users
-- ==============================================================================

UPDATE public.admins
SET name = 'Quản trị viên TravelLink (Super Admin)'
WHERE lower(email) = 'admin@travellink.ai'
   OR name LIKE '%?%'
   OR name LIKE '%' || chr(65533) || '%';

UPDATE auth.users
SET raw_user_meta_data = jsonb_set(
  COALESCE(raw_user_meta_data, '{}'::jsonb),
  '{full_name}',
  to_jsonb('Quản trị viên TravelLink (Super Admin)'::text),
  true
)
WHERE lower(email) = 'admin@travellink.ai'
   OR (
     id IN (SELECT id FROM public.admins)
     AND (
       raw_user_meta_data->>'full_name' LIKE '%?%'
       OR raw_user_meta_data->>'full_name' LIKE '%' || chr(65533) || '%'
     )
   );
