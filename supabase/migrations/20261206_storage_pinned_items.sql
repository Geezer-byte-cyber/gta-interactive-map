-- Owner-managed item shortcuts for storage inventories.
CREATE TABLE IF NOT EXISTS public.storage_pinned_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_id UUID NOT NULL REFERENCES public.storages(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  unit_weight INTEGER NOT NULL DEFAULT 0 CHECK (unit_weight >= 0),
  is_boxed BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS storage_pinned_items_storage_name_unique
  ON public.storage_pinned_items (storage_id, lower(name));

ALTER TABLE public.storage_pinned_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.storage_pinned_items TO authenticated;
GRANT INSERT, DELETE ON public.storage_pinned_items TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.storage_pinned_items TO service_role;

DROP POLICY IF EXISTS storage_pinned_items_select ON public.storage_pinned_items;
CREATE POLICY storage_pinned_items_select ON public.storage_pinned_items
FOR SELECT TO authenticated
USING (public.storage_is_visible_to_current_user(storage_id));

DROP POLICY IF EXISTS storage_pinned_items_owner_insert ON public.storage_pinned_items;
CREATE POLICY storage_pinned_items_owner_insert ON public.storage_pinned_items
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.user_profiles profile
    WHERE profile.user_id = auth.uid() AND profile.role = 'owner'
  )
);

DROP POLICY IF EXISTS storage_pinned_items_owner_delete ON public.storage_pinned_items;
CREATE POLICY storage_pinned_items_owner_delete ON public.storage_pinned_items
FOR DELETE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.user_profiles profile
    WHERE profile.user_id = auth.uid() AND profile.role = 'owner'
  )
);
