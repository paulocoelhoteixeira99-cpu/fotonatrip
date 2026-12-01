-- 029_video_support.sql — Video support: videos table, event video pricing, order_items video_id

-- =============================================================================
-- 1. Create videos table
-- =============================================================================
CREATE TABLE IF NOT EXISTS videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  photographer_id UUID NOT NULL,
  storage_path TEXT NOT NULL,
  watermark_path TEXT,
  thumbnail_path TEXT,
  original_filename TEXT,
  file_size BIGINT,
  duration_ms INT,
  price_cents INT NOT NULL DEFAULT 1500,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'ready', 'failed')),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =============================================================================
-- 2. Add video columns to events
-- =============================================================================
ALTER TABLE events ADD COLUMN IF NOT EXISTS video_price_cents INT DEFAULT NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS video_count INT NOT NULL DEFAULT 0;

-- =============================================================================
-- 3. Trigger: update_event_video_count()
-- =============================================================================
CREATE OR REPLACE FUNCTION update_event_video_count()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE events SET video_count = video_count + 1 WHERE id = NEW.event_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE events SET video_count = video_count - 1 WHERE id = OLD.event_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_update_event_video_count
  AFTER INSERT OR DELETE ON videos
  FOR EACH ROW
  EXECUTE FUNCTION update_event_video_count();

-- =============================================================================
-- 4. Trigger: set_video_price_from_event()
-- =============================================================================
CREATE OR REPLACE FUNCTION set_video_price_from_event()
RETURNS TRIGGER AS $$
BEGIN
  SELECT COALESCE(e.video_price_cents, e.price_per_photo_cents)
    INTO NEW.price_cents
    FROM events e
   WHERE e.id = NEW.event_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_set_video_price_from_event
  BEFORE INSERT ON videos
  FOR EACH ROW
  EXECUTE FUNCTION set_video_price_from_event();

-- =============================================================================
-- 5. Trigger: sync_event_video_prices()
-- =============================================================================
CREATE OR REPLACE FUNCTION sync_event_video_prices()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.video_price_cents IS DISTINCT FROM OLD.video_price_cents
     AND NEW.video_price_cents IS NOT NULL THEN
    UPDATE videos
       SET price_cents = NEW.video_price_cents
     WHERE event_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_sync_event_video_prices
  AFTER UPDATE ON events
  FOR EACH ROW
  EXECUTE FUNCTION sync_event_video_prices();

-- =============================================================================
-- 6. Alter order_items: nullable photo_id + video_id + check constraint
-- =============================================================================
ALTER TABLE order_items ALTER COLUMN photo_id DROP NOT NULL;

ALTER TABLE order_items ADD COLUMN IF NOT EXISTS video_id UUID REFERENCES videos(id);

ALTER TABLE order_items ADD CONSTRAINT chk_order_item_photo_or_video
  CHECK (
    (photo_id IS NOT NULL AND video_id IS NULL)
    OR
    (photo_id IS NULL AND video_id IS NOT NULL)
  );

-- =============================================================================
-- 7. RLS on videos
-- =============================================================================
ALTER TABLE videos ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view ready videos"
  ON videos FOR SELECT
  USING (status = 'ready');

CREATE POLICY "Photographers can view own processing videos"
  ON videos FOR SELECT
  USING (photographer_id = auth.uid());

CREATE POLICY "Photographers can insert own videos"
  ON videos FOR INSERT
  WITH CHECK (photographer_id = auth.uid());

CREATE POLICY "Photographers can update own videos"
  ON videos FOR UPDATE
  USING (photographer_id = auth.uid());

CREATE POLICY "Photographers can delete own videos"
  ON videos FOR DELETE
  USING (photographer_id = auth.uid());

CREATE POLICY "Event owner can delete event videos"
  ON videos FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM events
       WHERE events.id = videos.event_id
         AND events.photographer_id = auth.uid()
    )
  );

-- =============================================================================
-- 8. Indexes
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_videos_event_id ON videos(event_id);
CREATE INDEX IF NOT EXISTS idx_videos_photographer_id ON videos(photographer_id);
CREATE INDEX IF NOT EXISTS idx_videos_status ON videos(status);
CREATE INDEX IF NOT EXISTS idx_order_items_video_id ON order_items(video_id) WHERE video_id IS NOT NULL;
