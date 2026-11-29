ALTER TABLE public.user_module_permissions
  ADD COLUMN IF NOT EXISTS can_lock_combat_mode_only BOOLEAN NOT NULL DEFAULT FALSE;
