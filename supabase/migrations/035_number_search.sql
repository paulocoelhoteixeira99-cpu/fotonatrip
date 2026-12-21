-- 035_number_search.sql — Support for number-based photo search (bib numbers, race numbers)

-- 1. Add search_type to events (face = default, number = OCR only, both = face + number)
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS search_type text NOT NULL DEFAULT 'face'
  CHECK (search_type IN ('face', 'number', 'both'));

-- 2. Table to store detected numbers per photo
CREATE TABLE IF NOT EXISTS public.photo_numbers (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  photo_id uuid REFERENCES public.photos(id) ON DELETE CASCADE NOT NULL,
  event_id uuid REFERENCES public.events(id) ON DELETE CASCADE NOT NULL,
  detected_number text NOT NULL,
  confidence float,
  bbox_x float,
  bbox_y float,
  bbox_w float,
  bbox_h float,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Indexes for fast lookup
CREATE INDEX IF NOT EXISTS photo_numbers_event_number_idx
  ON public.photo_numbers(event_id, detected_number);

CREATE INDEX IF NOT EXISTS photo_numbers_photo_id_idx
  ON public.photo_numbers(photo_id);

-- 4. RLS
ALTER TABLE public.photo_numbers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Photo numbers are viewable by everyone"
  ON public.photo_numbers FOR SELECT USING (true);

CREATE POLICY "Photographers can manage own photo numbers"
  ON public.photo_numbers FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.photos p
      WHERE p.id = photo_numbers.photo_id
      AND p.photographer_id = auth.uid()
    )
  );

-- 5. Auto-set event_id on insert (like face_embeddings)
CREATE OR REPLACE FUNCTION public.set_photo_number_event_id()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.event_id IS NULL THEN
    SELECT p.event_id INTO NEW.event_id
    FROM public.photos p WHERE p.id = NEW.photo_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_set_photo_number_event_id
  BEFORE INSERT ON public.photo_numbers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_photo_number_event_id();

-- 6. Search function: find photos by number in an event
CREATE OR REPLACE FUNCTION public.search_photos_by_number(
  search_number text,
  filter_event_id uuid
)
RETURNS TABLE (
  photo_id uuid,
  detected_number text,
  confidence float,
  storage_path text,
  watermark_path text,
  event_id uuid,
  event_title text,
  photographer_name text,
  price_cents int,
  package_price_cents int
)
LANGUAGE plpgsql STABLE
AS $$
BEGIN
  RETURN QUERY
  SELECT DISTINCT ON (pn.photo_id)
    pn.photo_id,
    pn.detected_number,
    pn.confidence,
    p.storage_path,
    p.watermark_path,
    e.id AS event_id,
    e.title AS event_title,
    pr.full_name AS photographer_name,
    p.price_cents,
    e.package_price_cents
  FROM public.photo_numbers pn
  JOIN public.photos p ON p.id = pn.photo_id
  JOIN public.events e ON e.id = p.event_id
  JOIN public.profiles pr ON pr.id = p.photographer_id
  WHERE pn.event_id = filter_event_id
    AND pn.detected_number = search_number
    AND e.status = 'active'
    AND p.status = 'ready'
  ORDER BY pn.photo_id, pn.confidence DESC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.search_photos_by_number TO anon, authenticated;
