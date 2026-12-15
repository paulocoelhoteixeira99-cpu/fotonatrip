-- Remove FK constraint on cart_events.photo_id
-- cart_events is analytics-only; deleted photos should not block INSERT
ALTER TABLE public.cart_events DROP CONSTRAINT IF EXISTS cart_events_photo_id_fkey;
