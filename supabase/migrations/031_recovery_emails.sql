-- 031_recovery_emails.sql — RPC to find recovery email candidates

CREATE OR REPLACE FUNCTION get_recovery_candidates(
  p_campaign TEXT,
  p_test_email TEXT DEFAULT NULL
)
RETURNS TABLE(
  client_id UUID,
  email TEXT,
  first_name TEXT,
  event_id UUID,
  event_name TEXT,
  event_date DATE
) AS $$
BEGIN
  RETURN QUERY
  SELECT DISTINCT ON (au.id, e.id)
    au.id AS client_id,
    au.email::TEXT AS email,
    split_part(p.full_name, ' ', 1) AS first_name,
    e.id AS event_id,
    e.title AS event_name,
    e.event_date
  FROM orders o
    JOIN auth.users au  ON au.id = o.client_id
    JOIN profiles p     ON p.id = o.client_id
    JOIN order_items oi ON oi.order_id = o.id
    JOIN photos ph      ON ph.id = oi.photo_id
    JOIN events e       ON e.id = ph.event_id
  WHERE o.status = 'paid'
    AND e.event_date < now() - interval '1 month'
    AND (p_test_email IS NULL OR au.email = p_test_email)
    -- skip already sent for this campaign
    AND NOT EXISTS (
      SELECT 1 FROM recovery_emails re
      WHERE re.client_id = au.id
        AND re.event_id = e.id
        AND re.campaign = p_campaign
    )
  ORDER BY au.id, e.id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
