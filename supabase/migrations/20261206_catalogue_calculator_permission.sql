-- Give calculator users read-only access to catalogue prices without granting access to the Catalogue tab.
ALTER TABLE public.user_module_permissions
  ADD COLUMN IF NOT EXISTS can_view_calculator BOOLEAN NOT NULL DEFAULT FALSE;

-- The earlier category-visibility migration removed the per-item visibility
-- helper/table. Keep these policies self-contained and compatible with that schema.
DROP POLICY IF EXISTS catalogue_categories_select ON public.catalogue_categories;
CREATE POLICY catalogue_categories_select ON public.catalogue_categories
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.user_profiles p
    WHERE p.user_id = auth.uid() AND p.role = 'owner'
  )
  OR EXISTS (
    SELECT 1
    FROM public.user_profiles p
    JOIN public.user_module_permissions mp ON mp.user_id = p.user_id
    WHERE p.user_id = auth.uid()
      AND p.account_type = 'knox'
      AND mp.can_view_calculator = TRUE
  )
  OR EXISTS (
    SELECT 1
    FROM public.user_profiles p
    JOIN public.user_module_permissions mp ON mp.user_id = p.user_id
    WHERE p.user_id = auth.uid()
      AND p.account_type = 'knox'
      AND mp.can_view_catalogue = TRUE
  )
  OR (
    EXISTS (
      SELECT 1 FROM public.user_module_permissions mp
      WHERE mp.user_id = auth.uid() AND mp.can_view_catalogue = TRUE
    )
    AND EXISTS (
      SELECT 1 FROM public.catalogue_category_permissions cp
      WHERE cp.category_id = catalogue_categories.id
        AND cp.user_id = auth.uid()
    )
  )
);

DROP POLICY IF EXISTS catalogue_items_select ON public.catalogue_items;
CREATE POLICY catalogue_items_select ON public.catalogue_items
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.user_profiles p
    WHERE p.user_id = auth.uid() AND p.role = 'owner'
  )
  OR EXISTS (
    SELECT 1
    FROM public.user_profiles p
    JOIN public.user_module_permissions mp ON mp.user_id = p.user_id
    WHERE p.user_id = auth.uid()
      AND p.account_type = 'knox'
      AND mp.can_view_calculator = TRUE
  )
  OR EXISTS (
    SELECT 1
    FROM public.user_profiles p
    JOIN public.user_module_permissions mp ON mp.user_id = p.user_id
    WHERE p.user_id = auth.uid()
      AND p.account_type = 'knox'
      AND mp.can_view_catalogue = TRUE
  )
  OR (
    EXISTS (
      SELECT 1 FROM public.user_module_permissions mp
      WHERE mp.user_id = auth.uid() AND mp.can_view_catalogue = TRUE
    )
    AND EXISTS (
      SELECT 1
      FROM public.catalogue_category_permissions cp
      WHERE cp.category_id = catalogue_items.category_id
        AND cp.user_id = auth.uid()
    )
  )
);
