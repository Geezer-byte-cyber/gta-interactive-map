-- Keep boxed and unboxed versions of the same named item as separate rows.
ALTER TABLE public.storage_items
  DROP CONSTRAINT IF EXISTS storage_items_storage_id_name_key;

ALTER TABLE public.storage_items
  ADD CONSTRAINT storage_items_storage_id_name_boxed_key
  UNIQUE (storage_id, name, is_boxed);

-- Add a persistent boxed flag to storage inventory and movement history.
ALTER TABLE public.storage_items
  ADD COLUMN IF NOT EXISTS is_boxed BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.storage_item_movements
  ADD COLUMN IF NOT EXISTS is_boxed BOOLEAN NOT NULL DEFAULT FALSE;

-- Replace the existing RPC signature so boxed state is recorded server-side.
DROP FUNCTION IF EXISTS public.adjust_storage_item(UUID, TEXT, TEXT, INTEGER, NUMERIC);

CREATE OR REPLACE FUNCTION public.adjust_storage_item(
  p_storage_id UUID,
  p_item_name TEXT,
  p_action TEXT,
  p_quantity INTEGER,
  p_unit_weight NUMERIC DEFAULT NULL,
  p_is_boxed BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $inventory$
DECLARE
  v_user UUID := auth.uid();
  v_username TEXT;
  v_item public.storage_items%ROWTYPE;
  v_weight INTEGER;
  v_is_boxed BOOLEAN := FALSE;
  v_current_weight NUMERIC(14,0);
  v_capacity NUMERIC(14,0);
BEGIN
  IF v_user IS NULL OR NOT public.storage_is_visible_to_current_user(p_storage_id) THEN
    RAISE EXCEPTION 'You do not have access to this storage.';
  END IF;

  SELECT username INTO v_username
  FROM public.user_profiles
  WHERE user_id = v_user;

  IF NULLIF(TRIM(p_item_name), '') IS NULL OR p_action NOT IN ('add', 'remove')
     OR p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Enter an item name and a quantity greater than zero.';
  END IF;

  SELECT * INTO v_item
  FROM public.storage_items
  WHERE storage_id = p_storage_id AND LOWER(name) = LOWER(TRIM(p_item_name))
    AND is_boxed = CASE WHEN p_action = 'add' THEN COALESCE(p_is_boxed, FALSE) ELSE COALESCE(p_is_boxed, FALSE) END
  FOR UPDATE;

  IF p_action = 'add' THEN
    IF v_item.id IS NULL THEN
      IF p_is_boxed THEN
        v_weight := 0;
        v_is_boxed := TRUE;
      ELSE
        IF p_unit_weight IS NULL OR p_unit_weight < 0 OR p_unit_weight <> TRUNC(p_unit_weight) THEN
          RAISE EXCEPTION 'Enter a whole-number weight for one item.';
        END IF;
        v_weight := p_unit_weight::INTEGER;
      END IF;
    ELSE
      v_weight := v_item.unit_weight;
      v_is_boxed := v_item.is_boxed;
    END IF;

    SELECT COALESCE(SUM(quantity * unit_weight), 0) INTO v_current_weight
    FROM public.storage_items WHERE storage_id = p_storage_id;

    SELECT capacity INTO v_capacity FROM public.storages WHERE id = p_storage_id;
    IF v_current_weight + (p_quantity * v_weight) > v_capacity THEN
      RAISE EXCEPTION 'Not enough capacity. Available: %', GREATEST(v_capacity - v_current_weight, 0);
    END IF;

    IF v_item.id IS NULL THEN
      INSERT INTO public.storage_items(storage_id, name, quantity, unit_weight, is_boxed)
      VALUES (p_storage_id, TRIM(p_item_name), p_quantity, v_weight, v_is_boxed)
      RETURNING * INTO v_item;
    ELSE
      UPDATE public.storage_items
      SET quantity = quantity + p_quantity, updated_at = NOW()
      WHERE id = v_item.id RETURNING * INTO v_item;
    END IF;
  ELSE
    IF v_item.id IS NULL OR v_item.quantity < p_quantity THEN
      RAISE EXCEPTION 'There are not enough of this item in the storage.';
    END IF;
    v_weight := v_item.unit_weight;
    v_is_boxed := v_item.is_boxed;
    IF v_item.quantity = p_quantity THEN
      DELETE FROM public.storage_items WHERE id = v_item.id;
      v_item.id := NULL;
    ELSE
      UPDATE public.storage_items
      SET quantity = quantity - p_quantity, updated_at = NOW()
      WHERE id = v_item.id RETURNING * INTO v_item;
    END IF;
  END IF;

  INSERT INTO public.storage_item_movements(storage_id, item_id, item_name, action, quantity, unit_weight, created_by, logged_by_username, is_boxed)
  VALUES (p_storage_id, v_item.id, TRIM(p_item_name), p_action, p_quantity, v_weight, v_user, COALESCE(v_username, 'Unknown user'), v_is_boxed);

  RETURN jsonb_build_object('success', TRUE);
END;
$inventory$;

GRANT EXECUTE ON FUNCTION public.adjust_storage_item(UUID, TEXT, TEXT, INTEGER, NUMERIC, BOOLEAN) TO authenticated;
