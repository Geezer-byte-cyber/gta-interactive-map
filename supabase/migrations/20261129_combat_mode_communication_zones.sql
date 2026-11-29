-- Knox HQ Combat Mode and shared communication zones
ALTER TABLE public.map_categories
  ADD COLUMN IF NOT EXISTS show_in_combat_mode BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.user_module_permissions
  ADD COLUMN IF NOT EXISTS can_view_combat_zones BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS can_create_combat_zones BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS can_edit_combat_zones BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS can_delete_combat_zones BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.communication_zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#ff8a24',
  coordinates JSONB NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT communication_zones_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT communication_zones_coordinates_polygon CHECK (
    jsonb_typeof(coordinates) = 'array' AND jsonb_array_length(coordinates) >= 3
  )
);

ALTER TABLE public.communication_zones ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.knox_is_owner()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles WHERE user_id = auth.uid() AND role = 'owner'); $$;

CREATE OR REPLACE FUNCTION public.knox_zone_permission(permission_name TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE allowed BOOLEAN := FALSE;
BEGIN
  SELECT CASE permission_name
    WHEN 'view' THEN can_view_combat_zones
    WHEN 'create' THEN can_create_combat_zones
    WHEN 'edit' THEN can_edit_combat_zones
    WHEN 'delete' THEN can_delete_combat_zones
    ELSE FALSE END
  INTO allowed
  FROM public.user_module_permissions WHERE user_id = auth.uid();
  RETURN COALESCE(allowed, FALSE);
END;
$$;

DROP POLICY IF EXISTS "communication zones view" ON public.communication_zones;
CREATE POLICY "communication zones view" ON public.communication_zones
  FOR SELECT TO authenticated
  USING (public.knox_is_owner() OR public.knox_zone_permission('view'));

DROP POLICY IF EXISTS "communication zones create" ON public.communication_zones;
CREATE POLICY "communication zones create" ON public.communication_zones
  FOR INSERT TO authenticated
  WITH CHECK (public.knox_is_owner() OR public.knox_zone_permission('create'));

DROP POLICY IF EXISTS "communication zones edit" ON public.communication_zones;
CREATE POLICY "communication zones edit" ON public.communication_zones
  FOR UPDATE TO authenticated
  USING (public.knox_is_owner() OR public.knox_zone_permission('edit'))
  WITH CHECK (public.knox_is_owner() OR public.knox_zone_permission('edit'));

DROP POLICY IF EXISTS "communication zones delete" ON public.communication_zones;
CREATE POLICY "communication zones delete" ON public.communication_zones
  FOR DELETE TO authenticated
  USING (public.knox_is_owner() OR public.knox_zone_permission('delete'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.communication_zones TO authenticated;
GRANT ALL ON public.communication_zones TO service_role;
GRANT EXECUTE ON FUNCTION public.knox_is_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION public.knox_zone_permission(TEXT) TO authenticated;
