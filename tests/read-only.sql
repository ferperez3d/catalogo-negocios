-- Read-only configuration checks. No fixtures, role changes, DDL, or writes.
-- These inspect the installed grants/policies; they do not replace a two-owner
-- behavioral test. No user records or credentials are returned.

select 'businesses RLS enabled' as check_name,
       coalesce((select relrowsecurity from pg_catalog.pg_class where oid=pg_catalog.to_regclass('public.businesses')),false) as passed
union all select 'anonymous has no business table SELECT',not pg_catalog.has_table_privilege('anon','public.businesses','SELECT')
union all select 'authenticated has business SELECT',pg_catalog.has_table_privilege('authenticated','public.businesses','SELECT')
union all select 'anonymous has no direct business writes',not pg_catalog.has_table_privilege('anon','public.businesses','INSERT,UPDATE,DELETE,TRUNCATE')
union all select 'authenticated has no direct business writes',not pg_catalog.has_table_privilege('authenticated','public.businesses','INSERT,UPDATE,DELETE,TRUNCATE')
union all select 'anonymous cannot create via RPC',not pg_catalog.has_function_privilege('anon','public.create_business(text)','EXECUTE')
union all select 'anonymous cannot save via RPC',not pg_catalog.has_function_privilege('anon','public.save_business_records(uuid,jsonb)','EXECUTE')
union all select 'authenticated can create via RPC',pg_catalog.has_function_privilege('authenticated','public.create_business(text)','EXECUTE')
union all select 'authenticated can save via RPC',pg_catalog.has_function_privilege('authenticated','public.save_business_records(uuid,jsonb)','EXECUTE')
union all select 'anonymous can read public DTO',pg_catalog.has_function_privilege('anon','public.get_public_catalog(text)','EXECUTE')
union all select 'authenticated can read public DTO',pg_catalog.has_function_privilege('authenticated','public.get_public_catalog(text)','EXECUTE')
union all select 'internal normalizer is not a client RPC',not pg_catalog.has_function_privilege('anon','private.mostrador_settings(jsonb,uuid,uuid)','EXECUTE') and not pg_catalog.has_function_privilege('authenticated','private.mostrador_settings(jsonb,uuid,uuid)','EXECUTE')
union all select 'storage objects RLS enabled',coalesce((select relrowsecurity from pg_catalog.pg_class where oid=pg_catalog.to_regclass('storage.objects')),false)
union all select 'catalog bucket is private and capped at 2 MiB',coalesce((select not public and file_size_limit=2097152 from storage.buckets where id='catalog-media'),false)
union all select 'catalog bucket allows only raster MIME types',coalesce((select allowed_mime_types @> array['image/png','image/jpeg','image/webp']::text[] and allowed_mime_types <@ array['image/png','image/jpeg','image/webp']::text[] from storage.buckets where id='catalog-media'),false);

select p.oid::pg_catalog.regprocedure::text as function_name,
       p.prosecdef as security_definer,
       exists(select 1 from pg_catalog.unnest(coalesce(p.proconfig,array[]::text[])) config
              where config like 'search_path=%' and pg_catalog.replace(pg_catalog.replace(pg_catalog.substr(config,13),'"',''),' ','')='') as empty_search_path
from pg_catalog.pg_proc p
where p.oid in (
  'public.create_business(text)'::pg_catalog.regprocedure,
  'public.save_business_records(uuid,jsonb)'::pg_catalog.regprocedure,
  'public.get_public_catalog(text)'::pg_catalog.regprocedure,
  'private.mostrador_media_owned(text)'::pg_catalog.regprocedure,
  'private.safe_media_visible(text)'::pg_catalog.regprocedure,
  'private.mostrador_media_can_insert(text)'::pg_catalog.regprocedure,
  'private.mostrador_media_can_delete(text)'::pg_catalog.regprocedure
)
order by function_name;

-- Expressions are returned for review rather than claiming text matching proves
-- authorization. Expected: owner_id=auth.uid(), exact published image refs,
-- and restrictive guards covering SELECT/INSERT/DELETE/UPDATE for this bucket.
select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
from pg_catalog.pg_policies
where (schemaname='public' and tablename='businesses')
   or (schemaname='storage' and tablename='objects' and policyname like 'mostrador_%')
order by schemaname,tablename,policyname;

select 'four restrictive storage guards exist' as check_name,count(*)=4 as passed
from pg_catalog.pg_policies
where schemaname='storage' and tablename='objects' and permissive='RESTRICTIVE'
  and policyname in('mostrador_media_read_guard','mostrador_media_insert_guard','mostrador_media_delete_guard','mostrador_media_update_guard');

-- Calling this read-only RPC for an invalid slug must not return a private DTO.
do $$
declare dto jsonb;
begin
  begin
    select public.get_public_catalog('__read_only_missing__') into dto;
  exception when no_data_found then
    raise notice 'PASS: unavailable public slug returns no data';
    return;
  end;
  if dto is not null then raise exception 'FAIL: unavailable slug returned a DTO'; end if;
  raise notice 'PASS: unavailable public slug returns no data';
end $$;

