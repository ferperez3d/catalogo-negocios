-- Mostrador authorization regression checks (PostgreSQL / Supabase).
-- Run only after applying this application's migration, in an explicitly
-- authorized test project, as an administrator. No real users or secrets.
-- This transaction creates fictional auth/storage metadata fixtures and always
-- rolls them back. It does not upload blobs or call external services.
-- A raised exception means a failed assertion; do not continue after an error.
-- Storage HTTP MIME/size enforcement and signed-URL expiry need separate HTTP
-- tests: inserting metadata here exercises RLS, not the Storage upload service.

begin;

select set_config('mostrador_test.owner_a','11111111-1111-4111-8111-111111111111',true);
select set_config('mostrador_test.owner_b','22222222-2222-4222-8222-222222222222',true);
select set_config('mostrador_test.business_a','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('mostrador_test.business_b','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select set_config('mostrador_test.business_private','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);

create function pg_temp.v(p_key text) returns text language sql stable
set search_path = '' as $$ select current_setting('mostrador_test.' || p_key) $$;

create function pg_temp.assert_true(p_ok boolean,p_label text) returns void
language plpgsql set search_path = '' as $$
begin
  if p_ok is distinct from true then raise exception 'FAIL: %',p_label; end if;
  raise notice 'PASS: %',p_label;
end $$;

create function pg_temp.assert_denied(p_sql text,p_label text) returns void
language plpgsql set search_path = '' as $$
begin
  begin
    execute p_sql;
  exception when insufficient_privilege or no_data_found or raise_exception or
                 check_violation or invalid_parameter_value then
    raise notice 'PASS: %',p_label;
    return;
  end;
  raise exception 'FAIL: % (operation unexpectedly succeeded)',p_label;
end $$;

create function pg_temp.assert_no_write(p_sql text,p_label text) returns void
language plpgsql set search_path = '' as $$
declare affected bigint;
begin
  begin
    execute p_sql;
    get diagnostics affected = row_count;
  exception when insufficient_privilege then
    raise notice 'PASS: %',p_label;
    return;
  end;
  if affected <> 0 then raise exception 'FAIL: % (% rows changed)',p_label,affected; end if;
  raise notice 'PASS: %',p_label;
end $$;

create function pg_temp.ref(p_business text,p_file integer) returns text
language sql stable set search_path = '' as $$
  select 'storage:catalog-media/' || pg_temp.v(case when p_business = 'business_b' then 'owner_b' else 'owner_a' end) || '/' || pg_temp.v(p_business) || '/' ||
         ('10000000-0000-4000-8000-' || lpad(p_file::text,12,'0')) || '.png'
$$;

create function pg_temp.settings(p_name text,p_logo text default '') returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('name',p_name,'tagline','','description','','logo',p_logo,'cover','','primaryColor','#08755c','accentColor','#f0f5f1','catalogTitle','','about','','whatsapp','','email','','website','','address','','hours','','socials',jsonb_build_object('instagram','','facebook','','tiktok','','youtube',''))
$$;

create function pg_temp.product(p_id text,p_name text,p_ref text,p_visible boolean default true) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id',p_id,'kind','product','name',p_name,'description','Producto ficticio de una prueba con rollback.','category','','priceType','range','price','250','priceMax','350','measurements','','materials','','details','','availability','available','visible',p_visible,'photos',jsonb_build_array(jsonb_build_object('name','fixture.png','data',p_ref)))
$$;

-- The assertion helpers are temporary invoker functions, never privileged.
grant execute on function pg_temp.v(text),pg_temp.assert_true(boolean,text),
  pg_temp.assert_denied(text,text),pg_temp.assert_no_write(text,text),
  pg_temp.ref(text,integer),pg_temp.settings(text,text),
  pg_temp.product(text,text,text,boolean) to anon,authenticated;

select pg_temp.assert_true(to_regclass('public.businesses') is not null,'businesses table exists');
select pg_temp.assert_true((select relrowsecurity from pg_class where oid='public.businesses'::regclass),'businesses RLS is enabled');
select pg_temp.assert_true(to_regprocedure('public.create_business(text)') is not null,'create_business RPC exists');
select pg_temp.assert_true(to_regprocedure('public.save_business_records(uuid,jsonb)') is not null,'save_business_records RPC exists');
select pg_temp.assert_true(to_regprocedure('public.get_public_catalog(text)') is not null,'get_public_catalog RPC exists');
select pg_temp.assert_true(not has_table_privilege('anon','public.businesses','SELECT'),'anon cannot query private business columns directly');
select pg_temp.assert_true(has_table_privilege('authenticated','public.businesses','SELECT'),'authenticated can query rows through owner RLS');
select pg_temp.assert_true(not has_table_privilege('anon','public.businesses','INSERT,UPDATE,DELETE'),'anon has no direct business writes');
select pg_temp.assert_true(not has_table_privilege('authenticated','public.businesses','INSERT,UPDATE,DELETE'),'authenticated has no direct business writes');
select pg_temp.assert_true(not has_function_privilege('anon','public.create_business(text)','EXECUTE'),'anon cannot create businesses through RPC');
select pg_temp.assert_true(not has_function_privilege('anon','public.save_business_records(uuid,jsonb)','EXECUTE'),'anon cannot save records through RPC');
select pg_temp.assert_true(has_function_privilege('anon','public.get_public_catalog(text)','EXECUTE'),'anon can call the public catalog RPC');
select pg_temp.assert_true(has_function_privilege('authenticated','public.create_business(text)','EXECUTE') and has_function_privilege('authenticated','public.save_business_records(uuid,jsonb)','EXECUTE'),'authenticated has explicit write RPC grants');
select pg_temp.assert_true(not has_function_privilege('anon','private.mostrador_settings(jsonb,uuid,uuid)','EXECUTE') and not has_function_privilege('authenticated','private.mostrador_settings(jsonb,uuid,uuid)','EXECUTE'),'normalization helpers cannot be invoked directly by clients');
select pg_temp.assert_true((select relrowsecurity from pg_class where oid='storage.objects'::regclass),'storage object RLS is enabled');
select pg_temp.assert_true(not exists(
  select 1 from pg_proc p where p.oid in (
    'public.create_business(text)'::regprocedure,
    'public.save_business_records(uuid,jsonb)'::regprocedure,
    'public.get_public_catalog(text)'::regprocedure)
  and (not p.prosecdef or not exists(select 1 from unnest(coalesce(p.proconfig,array[]::text[])) config where config like 'search_path=%' and replace(replace(substr(config,13),'"',''),' ','')=''))
),'privileged RPCs are security definer with an empty search_path');
select pg_temp.assert_true((select public=false and file_size_limit=2097152 and allowed_mime_types @> array['image/png','image/jpeg','image/webp']::text[] and not ('image/svg+xml'=any(allowed_mime_types)) from storage.buckets where id='catalog-media'),'media bucket is private, limited to 2 MiB and raster image MIME types');

-- Refuse to touch a project if one of the reserved fictional fixture IDs is
-- already present. There is no ON CONFLICT that could replace a real account.
select pg_temp.assert_true(not exists(select 1 from auth.users where id in(pg_temp.v('owner_a')::uuid,pg_temp.v('owner_b')::uuid)),'fictional user IDs are unused');
select pg_temp.assert_true(not exists(select 1 from public.businesses where id in(pg_temp.v('business_a')::uuid,pg_temp.v('business_b')::uuid,pg_temp.v('business_private')::uuid)),'fictional business IDs are unused');

insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
  (pg_temp.v('owner_a')::uuid,'authenticated','authenticated','mostrador-rls-a@example.invalid','',now(),'{}'::jsonb,'{}'::jsonb,now(),now()),
  (pg_temp.v('owner_b')::uuid,'authenticated','authenticated','mostrador-rls-b@example.invalid','',now(),'{}'::jsonb,'{}'::jsonb,now(),now());

insert into public.businesses(id,owner_id,name,slug,published,settings_json,products_json,draft_json) values
  (pg_temp.v('business_a')::uuid,pg_temp.v('owner_a')::uuid,'Owner A QA','qa-security-owner-a',true,
    pg_temp.settings('Owner A QA',pg_temp.ref('business_a',1))||jsonb_build_object('internalOnly','INTERNAL_ONLY_A_QA'),
    jsonb_build_array(pg_temp.product('10000000-0000-4000-8000-000000000010','PUBLIC_A_QA',pg_temp.ref('business_a',2))||jsonb_build_object('ownerNote','PRIVATE_VISIBLE_NOTE_QA'),pg_temp.product('10000000-0000-4000-8000-000000000011','HIDDEN_A_QA',pg_temp.ref('business_a',3),false)),
    pg_temp.product('','DRAFT_A_QA',pg_temp.ref('business_a',4))),
  (pg_temp.v('business_b')::uuid,pg_temp.v('owner_b')::uuid,'Owner B QA','qa-security-owner-b',true,
    pg_temp.settings('Owner B QA'),
    jsonb_build_array(pg_temp.product('20000000-0000-4000-8000-000000000010','PUBLIC_B_QA',pg_temp.ref('business_b',1)),pg_temp.product('20000000-0000-4000-8000-000000000011','HIDDEN_B_QA',pg_temp.ref('business_b',2),false)),
    pg_temp.product('','DRAFT_B_QA',pg_temp.ref('business_b',3))),
  (pg_temp.v('business_private')::uuid,pg_temp.v('owner_a')::uuid,'Unpublished QA','qa-security-unpublished',false,
    pg_temp.settings('Unpublished QA',pg_temp.ref('business_private',1)),
    jsonb_build_array(pg_temp.product('30000000-0000-4000-8000-000000000010','UNPUBLISHED_QA',pg_temp.ref('business_private',1))),
    '{}'::jsonb);

insert into storage.objects(bucket_id,name,metadata)
select 'catalog-media',substring(reference from length('storage:catalog-media/')+1),jsonb_build_object('mimetype','image/png','size',100)
from (values
  (pg_temp.ref('business_a',1)),(pg_temp.ref('business_a',2)),(pg_temp.ref('business_a',3)),
  (pg_temp.ref('business_a',4)),(pg_temp.ref('business_a',5)),
  (pg_temp.ref('business_b',1)),(pg_temp.ref('business_b',2)),(pg_temp.ref('business_b',3)),
  (pg_temp.ref('business_private',1))
) fixtures(reference);

-- Simulate a pre-existing overly broad permissive policy. The application's
-- restrictive guards must still block hidden reads and unauthorized writes.
-- This policy is not committed and cannot affect any other session.
create policy mostrador_qa_broad_rollback_only on storage.objects
  for all to anon,authenticated using (true) with check (true);

-- Anonymous: only the public DTO and exactly referenced public media.
set local role anon;
select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','anon',true),set_config('request.jwt.claims','{"role":"anon"}',true);
select pg_temp.assert_true(auth.uid() is null,'anonymous claims do not create an owner');
select pg_temp.assert_denied('select * from public.businesses','anon cannot bypass the DTO with a direct table query');
select pg_temp.assert_denied('select public.create_business(''Anonymous QA'')','anon business RPC denied');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),'[["draft",{}]]'),'anon record RPC denied');
do $$ declare dto jsonb; begin
  dto := public.get_public_catalog('qa-security-owner-a');
  perform pg_temp.assert_true(dto->'business'->>'id'=pg_temp.v('business_a'),'public catalog returns the requested business');
  perform pg_temp.assert_true(jsonb_array_length(dto->'products')=1 and dto->'products'->0->>'name'='PUBLIC_A_QA','public DTO contains exactly visible=true products');
  perform pg_temp.assert_true(not(dto ? 'draft') and not(dto->'business' ? 'owner_id') and not(dto->'business' ? 'ownerId') and dto::text not like '%HIDDEN_A_QA%' and dto::text not like '%DRAFT_A_QA%','public DTO has no owner, hidden product, or draft data');
  perform pg_temp.assert_true(dto::text not like '%INTERNAL_ONLY_A_QA%' and dto::text not like '%PRIVATE_VISIBLE_NOTE_QA%','public whitelist strips unknown private keys from settings and visible products');
  begin
    dto := public.get_public_catalog('qa-security-unpublished');
    perform pg_temp.assert_true(dto is null,'unpublished business is unavailable to anon');
  exception when no_data_found or raise_exception then
    -- An explicit authorization/not-found exception is also an unavailable DTO.
    if sqlerrm like 'FAIL:%' then raise; end if;
    raise notice 'PASS: unpublished business is unavailable to anon';
  end;
end $$;
select pg_temp.assert_true((select count(*)=2 from storage.objects where bucket_id='catalog-media' and name like pg_temp.v('owner_a')||'/%'),'anon sees only owner A logo and visible photo, excluding hidden/draft/unreferenced/unpublished');
select pg_temp.assert_true((select count(*)=1 from storage.objects where bucket_id='catalog-media' and name like pg_temp.v('owner_b')||'/%'),'anon sees only the other published business visible photo');
select pg_temp.assert_no_write(format('insert into storage.objects(bucket_id,name) values(''catalog-media'',%L)',pg_temp.v('owner_a')||'/'||pg_temp.v('business_a')||'/90000000-0000-4000-8000-000000000001.png'),'anon cannot upload into a guessed owner folder');
select pg_temp.assert_no_write('delete from storage.objects where bucket_id=''catalog-media''','anon cannot delete public images');

-- Owner A: ownership is supplied by the verified JWT, never by request JSON.
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub',pg_temp.v('owner_a'),true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.v('owner_a'),'role','authenticated')::text,true);
select pg_temp.assert_true(auth.uid()=pg_temp.v('owner_a')::uuid,'JWT simulation selects owner A');
select pg_temp.assert_true((select count(*)=2 from public.businesses),'owner A sees only its two businesses');
select pg_temp.assert_true(not exists(select 1 from public.businesses where id=pg_temp.v('business_b')::uuid),'owner A cannot directly read owner B records');
select pg_temp.assert_true((select count(*)=6 from storage.objects where bucket_id='catalog-media' and name like pg_temp.v('owner_a')||'/%'),'owner A can read its hidden, draft, unreferenced and unpublished media');
select pg_temp.assert_true(not exists(select 1 from storage.objects where bucket_id='catalog-media' and name=substring(pg_temp.ref('business_b',2) from length('storage:catalog-media/')+1)),'owner A cannot read owner B hidden media');
select pg_temp.assert_no_write(format('update public.businesses set owner_id=%L::uuid where id=%L::uuid',pg_temp.v('owner_a'),pg_temp.v('business_b')),'owner A cannot take ownership with direct UPDATE');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_b'),'[["draft",{}]]'),'owner A cannot write owner B through RPC');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),'[["owner_id","22222222-2222-4222-8222-222222222222"]]'),'records cannot change owner_id');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),'[["published",false]]'),'records cannot bypass publication permissions');

do $$ declare dto jsonb; new_id uuid; begin
  dto := public.create_business('Created through owner RPC QA');
  new_id := (dto->>'id')::uuid;
  perform pg_temp.assert_true(new_id is not null and exists(select 1 from public.businesses where id=new_id and owner_id=auth.uid()),'create RPC derives owner_id from auth.uid');
  dto := public.save_business_records(pg_temp.v('business_a')::uuid,jsonb_build_array(jsonb_build_array('settings',pg_temp.settings('Owner A saved QA',pg_temp.ref('business_a',1)))));
  perform pg_temp.assert_true(dto->'settings'->>'name'='Owner A saved QA' and jsonb_array_length(dto->'products')=2 and dto->'draft'->>'name'='DRAFT_A_QA','owner save works and preserves hidden products and its draft');
end $$;

-- Foreign references must fail even if they are already public or the same
-- account owns both businesses. No signed URL or external image is persisted.
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),jsonb_build_array(jsonb_build_array('settings',pg_temp.settings('Bad logo QA',pg_temp.ref('business_b',1))))::text),'published media from another owner cannot become this business logo');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),jsonb_build_array(jsonb_build_array('settings',pg_temp.settings('Bad logo QA',pg_temp.ref('business_private',1))))::text),'another business of the same owner cannot supply this logo');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),jsonb_build_array(jsonb_build_array('settings',pg_temp.settings('Bad link QA')||jsonb_build_object('website','javascript:alert(1)')))::text),'executable website protocol rejected on the server');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),jsonb_build_array(jsonb_build_array('settings',pg_temp.settings('Bad social QA')||jsonb_build_object('socials',jsonb_build_object('instagram','https://instagram.com.attacker.invalid/qa'))))::text),'social lookalike domain rejected on the server');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),jsonb_build_array(jsonb_build_array('settings',pg_temp.settings('Bad color QA')||jsonb_build_object('primaryColor','red;display:none')))::text),'CSS injection rejected on the server');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),jsonb_build_array(jsonb_build_array('products',jsonb_build_array(pg_temp.product('10000000-0000-4000-8000-000000000010','Bad visibility QA',pg_temp.ref('business_a',2))||jsonb_build_object('visible','false'))))::text),'visibility must be a JSON boolean');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),jsonb_build_array(jsonb_build_array('products',jsonb_build_array(pg_temp.product('10000000-0000-4000-8000-000000000010','External QA','https://attacker.invalid/photo.png'))))::text),'external images cannot be stored as catalog references');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),jsonb_build_array(jsonb_build_array('settings',pg_temp.settings('MUST_NOT_COMMIT_QA')),jsonb_build_array('products',jsonb_build_array(pg_temp.product('10000000-0000-4000-8000-000000000010','Bad price QA',pg_temp.ref('business_a',2))||jsonb_build_object('price','-1'))))::text),'invalid multi-record save is rejected atomically');
select pg_temp.assert_true((select name='Owner A saved QA' from public.businesses where id=pg_temp.v('business_a')::uuid),'invalid save did not partially update the business name');

-- Storage inserts/deletes are owner-scoped and cannot move into another folder.
insert into storage.objects(bucket_id,name,metadata) values('catalog-media',pg_temp.v('owner_a')||'/'||pg_temp.v('business_a')||'/90000000-0000-4000-8000-000000000001.png','{"mimetype":"image/png","size":100}');
select pg_temp.assert_true(exists(select 1 from storage.objects where name=pg_temp.v('owner_a')||'/'||pg_temp.v('business_a')||'/90000000-0000-4000-8000-000000000001.png'),'owner can insert into its own business folder');
select pg_temp.assert_no_write(format('insert into storage.objects(bucket_id,name) values(''catalog-media'',%L)',pg_temp.v('owner_b')||'/'||pg_temp.v('business_b')||'/90000000-0000-4000-8000-000000000002.png'),'owner cannot upload with another owner prefix');
select pg_temp.assert_no_write(format('insert into storage.objects(bucket_id,name) values(''catalog-media'',%L)',pg_temp.v('owner_a')||'/'||pg_temp.v('business_b')||'/90000000-0000-4000-8000-000000000003.png'),'owner cannot forge a prefix around another business ID');
select pg_temp.assert_no_write(format('update storage.objects set name=%L where bucket_id=''catalog-media'' and name=%L',pg_temp.v('owner_b')||'/'||pg_temp.v('business_b')||'/90000000-0000-4000-8000-000000000004.png',substring(pg_temp.ref('business_a',5) from length('storage:catalog-media/')+1)),'storage rename cannot bypass ownership');
select pg_temp.assert_no_write(format('delete from storage.objects where bucket_id=''catalog-media'' and name=%L',substring(pg_temp.ref('business_b',1) from length('storage:catalog-media/')+1)),'owner cannot delete another owner public image');
delete from storage.objects where bucket_id='catalog-media' and name=pg_temp.v('owner_a')||'/'||pg_temp.v('business_a')||'/90000000-0000-4000-8000-000000000001.png';
select pg_temp.assert_true(not exists(select 1 from storage.objects where name=pg_temp.v('owner_a')||'/'||pg_temp.v('business_a')||'/90000000-0000-4000-8000-000000000001.png'),'owner can delete its own image metadata');

-- Hiding/removing a reference prevents new anonymous SELECT/signing. Already
-- issued signed URLs remain usable until expiry and cannot be revoked by RLS.
select public.save_business_records(pg_temp.v('business_a')::uuid,jsonb_build_array(
  jsonb_build_array('settings',pg_temp.settings('Owner A saved QA')),
  jsonb_build_array('products',jsonb_build_array(pg_temp.product('10000000-0000-4000-8000-000000000010','PUBLIC_A_QA',pg_temp.ref('business_a',2),false)))
));
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','anon',true),set_config('request.jwt.claims','{"role":"anon"}',true);
select pg_temp.assert_true((select count(*)=0 from storage.objects where bucket_id='catalog-media' and name like pg_temp.v('owner_a')||'/%'),'removing visible references denies fresh anonymous media access');
select pg_temp.assert_true(jsonb_array_length(public.get_public_catalog('qa-security-owner-a')->'products')=0,'hidden products disappear immediately from the public DTO');

-- Repeat the private checks as the other owner, then test quota isolation.
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub',pg_temp.v('owner_b'),true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.v('owner_b'),'role','authenticated')::text,true);
select pg_temp.assert_true((select count(*)=1 from public.businesses),'owner B sees only its own business');
select pg_temp.assert_true(not exists(select 1 from public.businesses where owner_id=pg_temp.v('owner_a')::uuid),'owner B cannot enumerate owner A');
select pg_temp.assert_denied(format('select public.save_business_records(%L::uuid,%L::jsonb)',pg_temp.v('business_a'),'[["draft",{}]]'),'owner B cannot save owner A either');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub',pg_temp.v('owner_a'),true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.v('owner_a'),'role','authenticated')::text,true);
do $$ declare total integer; i integer; begin
  select count(*) into total from public.businesses;
  for i in total+1..10 loop perform public.create_business('Quota business QA '||i); end loop;
  perform pg_temp.assert_true((select count(*)=10 from public.businesses),'business quota permits ten businesses for an owner');
end $$;
select pg_temp.assert_denied('select public.create_business(''Eleventh QA business'')','eleventh business is denied by a server quota');
do $$ declare total integer; i integer; begin
  select count(*) into total from storage.objects where bucket_id='catalog-media' and name like pg_temp.v('owner_a')||'/%';
  for i in total+1..200 loop
    insert into storage.objects(bucket_id,name,metadata) values('catalog-media',pg_temp.v('owner_a')||'/'||pg_temp.v('business_a')||'/'||(md5('mostrador-security-quota-'||i))::uuid::text||'.png','{"mimetype":"image/png","size":100}');
  end loop;
  perform pg_temp.assert_true((select count(*)=200 from storage.objects where bucket_id='catalog-media' and name like pg_temp.v('owner_a')||'/%'),'storage quota permits two hundred owner objects');
end $$;
select pg_temp.assert_no_write(format('insert into storage.objects(bucket_id,name) values(''catalog-media'',%L)',pg_temp.v('owner_a')||'/'||pg_temp.v('business_a')||'/90000000-0000-4000-8000-000000000099.png'),'two hundred and first storage object is denied');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub',pg_temp.v('owner_b'),true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.v('owner_b'),'role','authenticated')::text,true);
do $$ declare dto jsonb; begin
  dto := public.create_business('Owner B independent quota QA');
  perform pg_temp.assert_true((dto->>'id') is not null,'one owner reaching a quota does not block another');
end $$;

reset role;
select pg_temp.assert_true((select public=false from storage.buckets where id='catalog-media'),'tests never made the media bucket public');
-- No fixture, function, object metadata, user, or quota consumption is persisted.
rollback;

