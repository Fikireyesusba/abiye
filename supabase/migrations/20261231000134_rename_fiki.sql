-- =============================================================================
-- 0134 THE ASSISTANT IS CALLED "FIKI"
-- The name shown in every app comes from fikir_settings.name: "Fikir" becomes "Fiki" (a name the admin
-- changed to something else is kept). The welcome texts and the permission descriptions follow.
-- Internal names (fikir_* tables, fikir.* permission keys) stay as they are. Re-runnable.
-- =============================================================================
alter table public.fikir_settings alter column name set default 'Fiki';
update public.fikir_settings set name = 'Fiki' where name = 'Fikir';
update public.fikir_settings
   set welcome_en = replace(welcome_en, 'Fikir', 'Fiki'),
       welcome_am = replace(welcome_am, 'ፍቅር', 'ፊኪ')
 where welcome_en like '%Fikir%' or welcome_am like '%ፍቅር%';
update public.admin_permissions set description = replace(description, 'Fikir', 'Fiki') where description like '%Fikir%';
