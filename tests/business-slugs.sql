-- Existing-account integration test for the deployed slug migration.
-- Intentionally performs ONLY temporary slug changes on the two already
-- approved accounts/businesses; everything is rolled back. No Auth API,
-- users, businesses, products, files, emails, or persistent fixtures are made.
-- Run only when authorized for transactional slug checks. Do not COMMIT.
begin;
set local lock_timeout='5s';
set local statement_timeout='25s';

do $$
declare a_id uuid; b_id uuid; a_owner uuid; b_owner uuid;
begin
  select b.id,b.owner_id into strict a_id,a_owner from public.businesses b
    join private.platform_admins p on p.user_id=b.owner_id
    join auth.users u on u.id=b.owner_id
    join private.allowed_accounts aa on aa.email=lower(btrim(u.email)) and aa.enabled
    where u.email_confirmed_at is not null order by b.created_at limit 1;
  select b.id,b.owner_id into strict b_id,b_owner from public.businesses b
    join auth.users u on u.id=b.owner_id
    join private.allowed_accounts aa on aa.email=lower(btrim(u.email)) and aa.enabled
    where u.email_confirmed_at is not null and not exists(
      select 1 from private.platform_admins p where p.user_id=b.owner_id
    ) order by b.created_at limit 1;
  if a_owner=b_owner then raise exception 'Two distinct approved owners are required'; end if;
  perform set_config('audit.slug_a_business',a_id::text,true);
  perform set_config('audit.slug_b_business',b_id::text,true);
  perform set_config('audit.slug_a_owner',a_owner::text,true);
  perform set_config('audit.slug_b_owner',b_owner::text,true);
  perform set_config('audit.slug_old_a',(select slug from public.businesses where id=a_id),true);
  perform set_config('audit.slug_old_b',(select slug from public.businesses where id=b_id),true);
  perform set_config('audit.slug_temp_a','sql-check-a-'||replace(gen_random_uuid()::text,'-',''),true);
  perform set_config('audit.slug_temp_a2','sql-check-a2-'||replace(gen_random_uuid()::text,'-',''),true);
  perform set_config('audit.slug_temp_b','sql-check-b-'||replace(gen_random_uuid()::text,'-',''),true);
  perform set_config('audit.slug_content_hash',(select md5(string_agg(
    id::text||owner_id::text||name||published::text||settings_json::text||
    products_json::text||coalesce(draft_json::text,'null'),'|' order by id
  )) from public.businesses),true);
  perform set_config('request.jwt.claim.sub',a_owner::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a_owner,'role','authenticated')::text,true);
end $$;

set local role authenticated;
do $$
declare a_id uuid:=current_setting('audit.slug_a_business')::uuid;
  result jsonb; field text; failures integer:=0; t1 timestamptz; t2 timestamptz;
begin
  -- Strict server validation: no implicit trim/lower or Unicode lookalikes.
  foreach field in array array[null,'ab',repeat('a',61),'Nombre','mi--negocio',
    '-minombre','minombre-','mi_negocio','mi/negocio','mi negocio','café',' a-b',
    'a-b ','x?y','x#y']::text[] loop
    begin
      perform public.set_business_slug(a_id,field);
      raise exception 'Invalid slug unexpectedly accepted';
    exception when invalid_parameter_value then failures:=failures+1;
    end;
  end loop;
  foreach field in array array['admin','entrar','panel','assets','api','auth',
    'accesos','catalogo','producto','mostrador'] loop
    begin
      perform public.set_business_slug(a_id,field);
      raise exception 'Reserved slug unexpectedly accepted';
    exception when invalid_parameter_value then failures:=failures+1;
    end;
  end loop;
  if failures<>25 then raise exception 'Expected25 invalid/reserved denials'; end if;
  begin
    perform public.set_business_slug(current_setting('audit.slug_b_business')::uuid,current_setting('audit.slug_temp_a'));
    raise exception 'Admin must not rename another owner business';
  exception when no_data_found then null;
  end;
  result:=public.set_business_slug(a_id,current_setting('audit.slug_temp_a'));
  if result->>'slug'<>current_setting('audit.slug_temp_a') or result->>'id'<>a_id::text or
     (select count(*) from jsonb_object_keys(result))<>5 or
     not result ?& array['id','name','slug','createdAt','published'] then
    raise exception 'Setter metadata contract failed';
  end if;
  if public.get_public_catalog(current_setting('audit.slug_old_a'))#>>'{business,slug}'<>current_setting('audit.slug_temp_a') then
    raise exception 'Old alias did not resolve to new canonical slug';
  end if;
  select updated_at into t1 from public.businesses where id=a_id;
  perform public.set_business_slug(a_id,current_setting('audit.slug_temp_a'));
  select updated_at into t2 from public.businesses where id=a_id;
  if t1 is distinct from t2 then raise exception 'Same-slug no-op changed timestamp'; end if;
  perform public.set_business_slug(a_id,current_setting('audit.slug_temp_a2'));
  perform public.set_business_slug(a_id,current_setting('audit.slug_temp_a'));
  if public.get_public_catalog(current_setting('audit.slug_temp_a2'))#>>'{business,slug}'<>current_setting('audit.slug_temp_a') then
    raise exception 'Own prior alias could not be restored or resolved';
  end if;
  perform set_config('audit.slug_owner_a_pass','true',true);
  perform set_config('audit.slug_invalid_denials',failures::text,true);
end $$;

reset role;
do $$
declare claimed_email text;
begin
  select email into claimed_email from auth.users where id=current_setting('audit.slug_a_owner')::uuid;
  perform set_config('request.jwt.claim.sub',current_setting('audit.slug_b_owner'),true);
  perform set_config('request.jwt.claims',jsonb_build_object(
    'sub',current_setting('audit.slug_b_owner'),'role','authenticated',
    'email',claimed_email,'isAdmin',true,'user_metadata',
    jsonb_build_object('email',claimed_email,'isAdmin',true,'role','admin')
  )::text,true);
end $$;

set local role authenticated;
do $$
declare b_id uuid:=current_setting('audit.slug_b_business')::uuid;
  field text; conflicts integer:=0; access jsonb:=public.get_account_access();
begin
  if access->'allowed' is distinct from 'true'::jsonb or
     access->'isAdmin' is distinct from 'false'::jsonb then
    raise exception 'Forged metadata changed account access';
  end if;
  perform public.set_business_slug(b_id,current_setting('audit.slug_temp_b'));
  if public.get_public_catalog(current_setting('audit.slug_old_b'))#>>'{business,slug}'<>current_setting('audit.slug_temp_b') then
    raise exception 'Second owner alias did not resolve';
  end if;
  begin
    perform public.set_business_slug(current_setting('audit.slug_a_business')::uuid,'cross-owner-change');
    raise exception 'Cross-owner rename unexpectedly accepted';
  exception when no_data_found then null;
  end;
  foreach field in array array[current_setting('audit.slug_temp_a'),
    current_setting('audit.slug_old_a'),current_setting('audit.slug_temp_a2')] loop
    begin
      perform public.set_business_slug(b_id,field);
      raise exception 'Another business namespace was not reserved';
    exception when unique_violation then conflicts:=conflicts+1;
    end;
  end loop;
  if conflicts<>3 then raise exception 'Expected canonical and both old aliases reserved'; end if;
  if has_table_privilege('authenticated','private.business_slug_aliases','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or
     has_table_privilege('authenticated','public.businesses','INSERT,UPDATE,DELETE,TRUNCATE') then
    raise exception 'Unexpected direct table grants';
  end if;
  perform set_config('audit.slug_owner_b_pass','true',true);
  perform set_config('audit.slug_conflict_denials',conflicts::text,true);
end $$;

reset role;
do $$ begin
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims','{"role":"anon"}',true);
end $$;

set local role anon;
do $$
declare old_slug text; dto jsonb;
begin
  foreach old_slug in array array[current_setting('audit.slug_old_a'),current_setting('audit.slug_old_b')] loop
    dto:=public.get_public_catalog(old_slug);
    if (select count(*) from jsonb_object_keys(dto))<>3 or
       not dto ?& array['business','settings','products'] or
       (select count(*) from jsonb_object_keys(dto->'business'))<>3 or
       not (dto->'business') ?& array['id','name','slug'] or
       exists(select 1 from jsonb_array_elements(dto->'products') p where p->'visible' is distinct from 'true'::jsonb) then
      raise exception 'Alias public DTO or visibility contract failed';
    end if;
  end loop;
  begin
    perform public.set_business_slug(current_setting('audit.slug_a_business')::uuid,'anonymous-change');
    raise exception 'Anonymous setter unexpectedly accepted';
  exception when insufficient_privilege then null;
  end;
  if has_table_privilege('anon','private.business_slug_aliases','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then
    raise exception 'Anonymous alias table privileges found';
  end if;
  perform set_config('audit.slug_anon_pass','true',true);
end $$;

reset role;
do $$
declare current_hash text;
begin
  select md5(string_agg(id::text||owner_id::text||name||published::text||
    settings_json::text||products_json::text||coalesce(draft_json::text,'null'),
    '|' order by id)) into current_hash from public.businesses;
  if current_hash is distinct from current_setting('audit.slug_content_hash') then
    raise exception 'Product/settings/draft/ownership content changed';
  end if;
end $$;
select jsonb_build_object(
  'ownerA',current_setting('audit.slug_owner_a_pass')::boolean,
  'ownerB',current_setting('audit.slug_owner_b_pass')::boolean,
  'anonymousPublicAliases',current_setting('audit.slug_anon_pass')::boolean,
  'invalidAndReservedDenied',current_setting('audit.slug_invalid_denials')::integer,
  'otherBusinessCanonicalAndAliasesDenied',current_setting('audit.slug_conflict_denials')::integer,
  'sameSlugNoOp',true,'ownAliasRecovery',true,'crossOwnerBothDirectionsDenied',true,
  'publicDTOUnchanged',true,'contentAndOwnershipUnchanged',true,
  'allPublications',(select sum(jsonb_array_length(products_json)) from public.businesses),
  'newAuthUsers',0,'newBusinesses',0,'newPhotos',0,'emailsSent',0,
  'temporarySlugChangesOnly',true,'willRollback',true
) as slug_tests;
rollback;

