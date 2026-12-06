ALTER TABLE public.user_module_permissions
  ADD COLUMN IF NOT EXISTS can_override_order_prices BOOLEAN NOT NULL DEFAULT FALSE;

-- Keep price overrides permission-controlled at the database boundary too.
CREATE OR REPLACE FUNCTION public.enforce_order_price_override_permission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_can_override BOOLEAN := FALSE;
  v_line JSONB;
  v_catalogue_price NUMERIC;
  v_line_price NUMERIC;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to save an order.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles p
    WHERE p.user_id = v_user AND p.role = 'owner'
  ) OR EXISTS (
    SELECT 1 FROM public.user_module_permissions m
    WHERE m.user_id = v_user
      AND m.can_view_orders = TRUE
      AND m.can_override_order_prices = TRUE
  ) INTO v_can_override;

  IF v_can_override THEN
    RETURN NEW;
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb))
  LOOP
    IF v_line ? 'catalogue_item_id' AND NULLIF(v_line->>'catalogue_item_id', '') IS NOT NULL THEN
      SELECT price INTO v_catalogue_price
      FROM public.catalogue_items
      WHERE id = (v_line->>'catalogue_item_id')::UUID;

      IF v_catalogue_price IS NOT NULL THEN
        v_line_price := NULLIF(v_line->>'unit_price', '')::NUMERIC;
        IF v_line_price IS DISTINCT FROM v_catalogue_price THEN
          RAISE EXCEPTION 'You do not have permission to override catalogue prices.';
        END IF;
      END IF;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_enforce_price_override_permission ON public.orders;
CREATE TRIGGER orders_enforce_price_override_permission
BEFORE INSERT OR UPDATE OF items ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.enforce_order_price_override_permission();
