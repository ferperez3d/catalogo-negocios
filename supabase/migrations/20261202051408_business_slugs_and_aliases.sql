-- Requires the initial Mostrador and approved-accounts migrations.
-- Additive migration: existing slugs/products/settings stay unchanged.
-- A single private namespace reserves both canonical and historical slugs.
begin;

create table if not exists private.business_slug_aliases (
  slug text primary key check (
    pg_catalog.char_length(slug) between 1 and 100 and
    slug collate pg_catalog."C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  ),
  business_id uuid references public.businesses(id) on delete set null
    deferrable initially deferred,
  created_at timestamptz not null default pg_catalog.now()
);
create index if not exists business_slug_aliases_business_idx
  on private.business_slug_aliases(business_id) where business_id is not null;
alter table private.business_slug_aliases enable row level security;
revoke all on table private.business_slug_aliases
  from public,anon,authenticated,service_role,supabase_auth_admin;
-- No client policy: history is an internal lookup, never an API table.
-- A deleted business leaves a NULL tombstone, so old links cannot be claimed.

-- Block concurrent business writes only while seeding and installing the guard.
-- Reads and existing public catalogs remain available.
lock table public.businesses in share row exclusive mode;
insert into private.business_slug_aliases(slug,business_id)
  select b.slug,b.id from public.businesses b
  on conflict(slug) do nothing;
do $$
begin
  if exists (
    select 1 from public.businesses b
    left join private.business_slug_aliases a on a.slug=b.slug
    where a.business_id is distinct from b.id
  ) then
    raise exception using errcode='23505',
      message='No se pudo reservar el historial de enlaces existente.';
  end if;
end;
$$;

create or replace function private.mostrador_custom_slug(p_slug text)
returns text language plpgsql immutable security invoker set search_path='' as $$
begin
  if p_slug is null or pg_catalog.char_length(p_slug) not between 3 and 60 or
     p_slug collate pg_catalog."C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception using errcode='22023',
      message='Usa entre 3 y 60 letras minúsculas, números o guiones simples.';
  end if;
  if p_slug=any(array[
    'admin','administrar','administracion','entrar','panel','accesos','recuperar',
    'c','assets','api','auth','login','logout','registro','registrar','signup',
    'signin','signout','callback','oauth','reset-password','verify','confirm',
    'account','accounts','cuenta','cuentas','negocio','negocios','catalogo',
    'catalogos','producto','productos','media','storage','supabase','mostrador',
    'www','app','static','public','index','health','status','robots','sitemap',
    'favicon','legal','privacidad','terminos','ayuda','soporte'
  ]::text[]) then
    raise exception using errcode='22023',
      message='Ese enlace está reservado para Mostrador. Elige otro.';
  end if;
  return p_slug;
end;
$$;

create or replace function private.mostrador_reserve_business_slug()
returns trigger language plpgsql volatile security definer set search_path='' as $$
declare v_assigned uuid;
begin
  -- The namespace lock precedes the INSERT's uniqueness checks. It also
  -- serializes renames with generated slugs from create_business.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('mostrador:business-slug-namespace',0)
  );
  select a.business_id into v_assigned from private.business_slug_aliases a
    where a.slug=new.slug for update;
  if found then
    if v_assigned is distinct from new.id then
      raise exception using errcode='23505',
        message='Ese enlace ya está reservado. Elige otro.';
    end if;
  else
    -- Deferred FK permits reservation before the new business row exists.
    -- If its INSERT fails, this reservation rolls back with the statement.
    insert into private.business_slug_aliases(slug,business_id)
      values(new.slug,new.id);
  end if;
  return new;
end;
$$;
revoke all on function private.mostrador_custom_slug(text),
  private.mostrador_reserve_business_slug()
  from public,anon,authenticated,service_role,supabase_auth_admin;
create or replace trigger mostrador_reserve_business_slug
  before insert or update of slug on public.businesses
  for each row execute function private.mostrador_reserve_business_slug();

create or replace function public.set_business_slug(p_business_id uuid,p_slug text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_owner uuid:=auth.uid(); v_business public.businesses%rowtype; v_slug text;
begin
  if v_owner is null then
    raise exception using errcode='42501',message='Inicia sesión para cambiar el enlace.';
  end if;
  if not private.account_is_allowed() then
    raise exception using errcode='42501',message='Tu cuenta no tiene acceso autorizado.';
  end if;
  select * into v_business from public.businesses b
    where b.id=p_business_id and b.owner_id=v_owner for update;
  if not found then
    raise exception using errcode='P0002',message='No encontramos ese negocio.';
  end if;
  v_slug:=private.mostrador_custom_slug(p_slug);
  if v_business.slug<>v_slug then
    update public.businesses set slug=v_slug,updated_at=pg_catalog.now()
      where id=p_business_id and owner_id=v_owner returning * into v_business;
  end if;
  return pg_catalog.jsonb_build_object(
    'id',v_business.id,'name',v_business.name,'slug',v_business.slug,
    'createdAt',v_business.created_at,'published',v_business.published
  );
exception when unique_violation then
  raise exception using errcode='23505',
    message='Ese enlace ya está reservado. Elige otro.';
end;
$$;
revoke all on function public.set_business_slug(uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.set_business_slug(uuid,text) to authenticated;

-- Preserve the existing generated-name workflow; only cap NEW prefixes at47
-- so the generated slug is at most60 (47 + hyphen + 12 random hex digits).
-- Existing generated slugs, including legacy lengths up to100, are untouched.
create or replace function public.create_business(p_name text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_owner uuid:=auth.uid(); v_id uuid; v_name text; v_slug text;
  v_time timestamptz:=pg_catalog.now(); v_settings jsonb; v_draft jsonb;
begin
  if v_owner is null then raise exception using errcode='42501',message='Inicia sesión para crear un negocio.'; end if;
  if not private.account_is_allowed() then raise exception using errcode='42501',message='Tu cuenta no tiene acceso autorizado.'; end if;
  v_name:=private.mostrador_text(pg_catalog.jsonb_build_object('name',p_name),'name',100,true);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mostrador:owner:'||v_owner::text,0));
  if (select pg_catalog.count(*) from public.businesses b where b.owner_id=v_owner)>=10 then
    raise exception using errcode='22023',message='Tu cuenta admite hasta 10 negocios.';
  end if;
  v_id:=pg_catalog.gen_random_uuid();
  v_slug:=pg_catalog.btrim(pg_catalog.left(pg_catalog.lower(
    pg_catalog.regexp_replace(v_name,'[^A-Za-z0-9]+','-','g')),47),'-');
  if v_slug='' then v_slug:='negocio'; end if;
  v_slug:=v_slug||'-'||pg_catalog.left(pg_catalog.replace(v_id::text,'-',''),12);
  v_settings:=private.mostrador_settings(pg_catalog.jsonb_build_object('name',v_name),v_owner,v_id);
  v_draft:=private.mostrador_product('{}'::jsonb,v_owner,v_id,true);
  insert into public.businesses(id,owner_id,name,slug,published,settings_json,products_json,draft_json,created_at,updated_at)
    values(v_id,v_owner,v_name,v_slug,true,v_settings,'[]'::jsonb,v_draft,v_time,v_time);
  return pg_catalog.jsonb_build_object('id',v_id,'name',v_name,'slug',v_slug,'createdAt',v_time,'published',true);
end;
$$;
-- CREATE OR REPLACE retains existing grants; repeat the intended client scope.
revoke all on function public.create_business(text) from public,anon,authenticated;
grant execute on function public.create_business(text) to authenticated;

create or replace function public.get_public_catalog(p_slug text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_business public.businesses%rowtype; v_products jsonb;
begin
  -- Reader accepts legacy slugs up to100; editable slugs are strictly3..60.
  if p_slug is null or pg_catalog.char_length(p_slug)>100 or
     p_slug collate pg_catalog."C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception using errcode='P0002',message='No encontramos ese catálogo.';
  end if;
  select b.* into v_business from private.business_slug_aliases a
    join public.businesses b on b.id=a.business_id
    where a.slug=p_slug and b.published=true;
  if not found then raise exception using errcode='P0002',message='No encontramos ese catálogo.'; end if;
  select coalesce(pg_catalog.jsonb_agg(private.mostrador_public_product(product)),'[]'::jsonb)
    into v_products from pg_catalog.jsonb_array_elements(v_business.products_json) product
    where product->'visible'='true'::jsonb;
  return pg_catalog.jsonb_build_object(
    'business',pg_catalog.jsonb_build_object('id',v_business.id,'name',v_business.name,'slug',v_business.slug),
    'settings',private.mostrador_public_settings(v_business.settings_json),'products',v_products
  );
end;
$$;
revoke all on function public.get_public_catalog(text) from public,anon,authenticated;
grant execute on function public.get_public_catalog(text) to anon,authenticated;

comment on table private.business_slug_aliases is
  'Canonical and historical slug reservations; NULL business_id is a permanent tombstone. No client access.';

commit;

