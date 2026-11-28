ALTER TABLE public.user_module_permissions
ADD COLUMN IF NOT EXISTS can_view_recipe_library BOOLEAN NOT NULL DEFAULT FALSE;