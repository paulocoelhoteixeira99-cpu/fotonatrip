-- Block face search without event filter to prevent bot abuse and timeouts
CREATE OR REPLACE FUNCTION public.search_faces_by_embedding(
  query_embedding vector(512),
  similarity_threshold double precision DEFAULT 0.4,
  max_results integer DEFAULT 200,
  filter_event_id uuid DEFAULT NULL
)
RETURNS TABLE(
  photo_id uuid,
  similarity double precision,
  storage_path text,
  watermark_path text,
  event_id uuid,
  event_title text,
  photographer_name text,
  price_cents integer,
  package_price_cents integer
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Block global searches (no event filter) to prevent abuse
  IF filter_event_id IS NULL THEN
    RETURN;
  END IF;

  -- Set HNSW ef_search for better recall
  PERFORM set_config('hnsw.ef_search', '400', true);

  RETURN QUERY
    WITH candidates AS (
      SELECT fe.photo_id, fe.embedding <=> query_embedding AS distance
      FROM public.face_embeddings fe
      WHERE (filter_event_id IS NULL OR fe.event_id = filter_event_id)
      ORDER BY fe.embedding <=> query_embedding
      LIMIT 500
    )
    SELECT c.photo_id, (1 - c.distance)::float AS similarity,
      p.storage_path, p.watermark_path, e.id AS event_id, e.title AS event_title,
      pr.full_name AS photographer_name, p.price_cents, e.package_price_cents
    FROM candidates c
    JOIN public.photos p ON p.id = c.photo_id
    JOIN public.events e ON e.id = p.event_id
    JOIN public.profiles pr ON pr.id = p.photographer_id
    WHERE (1 - c.distance) > similarity_threshold AND e.status = 'active' AND p.status = 'ready'
    ORDER BY c.distance
    LIMIT max_results;
END;
$$;
