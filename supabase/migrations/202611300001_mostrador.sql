-- Mostrador: independent Supabase Auth, Postgres and private Storage.
-- Apply with the Supabase migration role. No credentials or user seed data.
begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to anon, authenticated;

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 100),
  published boolean not null default true,
  settings_json jsonb not null default '{}'::jsonb check (jsonb_typeof(settings_json) = 'object'),
  products_json jsonb not null default '[]'::jsonb check (jsonb_typeof(products_json) = 'array' and jsonb_array_length(products_json) <= 100),
  draft_json jsonb not null default '{}'::jsonb check (jsonb_typeof(draft_json) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index businesses_owner_idx on public.businesses(owner_id, created_at);
alter table public.businesses enable row level security;
revoke all on table public.businesses from public, anon, authenticated;
grant select on table public.businesses to authenticated;
create policy mostrador_business_owner_read on public.businesses
  for select to authenticated using (owner_id = (select auth.uid()));

-- All app record writes go through the authenticated RPCs below. There are no
-- direct client INSERT, UPDATE or DELETE grants or policies on businesses.
create function private.mostrador_text(p_input jsonb, p_key text, p_max integer, p_required boolean default false)
returns text language plpgsql immutable security invoker set search_path = '' as $$
declare v_text text;
begin
  if p_input -> p_key is null or p_input -> p_key = 'null'::jsonb then
    v_text := '';
  elsif pg_catalog.jsonb_typeof(p_input -> p_key) <> 'string' then
    raise exception using errcode = '22023', message = 'Revisa el formato del campo ' || p_key || '.';
  else v_text := pg_catalog.btrim(p_input ->> p_key);
  end if;
  if pg_catalog.char_length(v_text) > p_max
     or pg_catalog.regexp_replace(v_text, E'[\n\r\t]', '', 'g') ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Revisa la longitud o los caracteres del campo ' || p_key || '.';
  end if;
  if p_required and v_text = '' then
    raise exception using errcode = '22023', message = 'Completa el campo ' || p_key || '.';
  end if;
  return v_text;
end;
$$;

create function private.mostrador_url(p_value text, p_platform text default null)
returns text language plpgsql immutable security invoker set search_path = '' as $$
declare v_authority text; v_host text;
begin
  if p_value = '' then return ''; end if;
  if pg_catalog.char_length(p_value) > 500 or p_value ~ '[[:space:][:cntrl:]]'
     or pg_catalog.strpos(p_value, E'\\') > 0 or p_value !~* '^https?://' then
    raise exception using errcode = '22023', message = 'Pega un enlace completo que comience con https://.';
  end if;
  v_authority := pg_catalog.lower((pg_catalog.regexp_match(p_value, '^https?://([^/?#]+)', 'i'))[1]);
  if v_authority is null or v_authority = '' or pg_catalog.strpos(v_authority, '@') > 0
     or v_authority !~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$' then
    raise exception using errcode = '22023', message = 'Revisa la dirección del enlace.';
  end if;
  if p_platform is not null then
    if p_value !~* '^https://' or pg_catalog.strpos(v_authority, ':') > 0 then
      raise exception using errcode = '22023', message = 'Las redes sociales deben usar enlaces https://.';
    end if;
    v_host := v_authority;
    if not (
      (p_platform = 'instagram' and v_host ~ '(^|\.)instagram\.com$') or
      (p_platform = 'facebook' and v_host ~ '(^|\.)(facebook\.com|fb\.com)$') or
      (p_platform = 'tiktok' and v_host ~ '(^|\.)tiktok\.com$') or
      (p_platform = 'youtube' and v_host ~ '(^|\.)(youtube\.com|youtu\.be)$')
    ) then raise exception using errcode = '22023', message = 'El enlace no corresponde a la red social elegida.';
    end if;
  end if;
  return p_value;
end;
$$;

create function private.mostrador_media_path_valid(p_name text)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select p_name is not null and p_name ~
    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|webp)$';
$$;

create function private.mostrador_media_ref(p_ref text, p_owner uuid, p_business uuid)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare v_path text;
begin
  if p_ref = '' then return ''; end if;
  if pg_catalog.left(p_ref, 22) <> 'storage:catalog-media/' then
    raise exception using errcode = '22023', message = 'Vuelve a subir la imagen desde tu dispositivo.';
  end if;
  v_path := pg_catalog.substr(p_ref, 23);
  if not private.mostrador_media_path_valid(v_path)
     or pg_catalog.split_part(v_path, '/', 1) <> p_owner::text
     or pg_catalog.split_part(v_path, '/', 2) <> p_business::text
     or not exists (select 1 from storage.objects o where o.bucket_id = 'catalog-media' and o.name = v_path) then
    raise exception using errcode = '22023', message = 'La imagen no pertenece a este negocio o todavía no se ha subido.';
  end if;
  return 'storage:catalog-media/' || v_path;
end;
$$;

create function private.mostrador_settings(p_value jsonb, p_owner uuid, p_business uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_name text; v_phone_raw text; v_phone text; v_email text;
  v_primary text; v_accent text; v_socials jsonb;
begin
  if pg_catalog.jsonb_typeof(p_value) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'Revisa los datos del negocio.';
  end if;
  v_name := private.mostrador_text(p_value, 'name', 100, true);
  v_phone_raw := private.mostrador_text(p_value, 'whatsapp', 30);
  v_phone := pg_catalog.regexp_replace(v_phone_raw, '[[:space:]()+.-]', '', 'g');
  if v_phone_raw <> '' and (v_phone_raw !~ '^\+?[0-9[:space:]().-]+$' or v_phone !~ '^[1-9][0-9]{7,14}$'
     or (pg_catalog.left(v_phone, 2) = '52' and pg_catalog.char_length(v_phone) <> 12)) then
    raise exception using errcode = '22023', message = 'Revisa el WhatsApp e incluye el código de país.';
  end if;
  v_email := private.mostrador_text(p_value, 'email', 254);
  if v_email <> '' and v_email !~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$' then
    raise exception using errcode = '22023', message = 'Escribe un correo electrónico válido.';
  end if;
  v_primary := case when p_value ? 'primaryColor' then private.mostrador_text(p_value, 'primaryColor', 7) else '#08755c' end;
  v_accent := case when p_value ? 'accentColor' then private.mostrador_text(p_value, 'accentColor', 7) else '#f0f5f1' end;
  if v_primary !~* '^#[0-9a-f]{6}$' or v_accent !~* '^#[0-9a-f]{6}$' then
    raise exception using errcode = '22023', message = 'Elige colores válidos para tu negocio.';
  end if;
  v_socials := coalesce(p_value -> 'socials', '{}'::jsonb);
  if pg_catalog.jsonb_typeof(v_socials) <> 'object' then
    raise exception using errcode = '22023', message = 'Revisa las redes sociales del negocio.';
  end if;
  return pg_catalog.jsonb_build_object(
    'name', v_name,
    'tagline', private.mostrador_text(p_value, 'tagline', 100),
    'description', private.mostrador_text(p_value, 'description', 300),
    'logo', private.mostrador_media_ref(private.mostrador_text(p_value, 'logo', 600), p_owner, p_business),
    'cover', private.mostrador_media_ref(private.mostrador_text(p_value, 'cover', 600), p_owner, p_business),
    'primaryColor', pg_catalog.lower(v_primary), 'accentColor', pg_catalog.lower(v_accent),
    'catalogTitle', private.mostrador_text(p_value, 'catalogTitle', 100),
    'about', private.mostrador_text(p_value, 'about', 2000),
    'whatsapp', v_phone, 'email', v_email,
    'website', private.mostrador_url(private.mostrador_text(p_value, 'website', 500)),
    'address', private.mostrador_text(p_value, 'address', 400),
    'hours', private.mostrador_text(p_value, 'hours', 400),
    'socials', pg_catalog.jsonb_build_object(
      'instagram', private.mostrador_url(private.mostrador_text(v_socials, 'instagram', 500), 'instagram'),
      'facebook', private.mostrador_url(private.mostrador_text(v_socials, 'facebook', 500), 'facebook'),
      'tiktok', private.mostrador_url(private.mostrador_text(v_socials, 'tiktok', 500), 'tiktok'),
      'youtube', private.mostrador_url(private.mostrador_text(v_socials, 'youtube', 500), 'youtube')
    )
  );
end;
$$;

create function private.mostrador_price(p_value jsonb, p_key text, p_draft boolean)
returns text language plpgsql immutable security invoker set search_path = '' as $$
declare v_text text; v_number numeric;
begin
  if p_value -> p_key is null or p_value -> p_key = 'null'::jsonb then v_text := '';
  elsif pg_catalog.jsonb_typeof(p_value -> p_key) in ('string', 'number') then v_text := pg_catalog.btrim(p_value ->> p_key);
  else raise exception using errcode = '22023', message = 'Revisa el precio de la publicación.';
  end if;
  if pg_catalog.char_length(v_text) > 32 or v_text ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Revisa el precio de la publicación.';
  end if;
  if p_draft then return v_text; end if;
  if v_text !~ '^[0-9]+(\.[0-9]{1,2})?$' then
    raise exception using errcode = '22023', message = 'Escribe un precio válido con hasta dos decimales.';
  end if;
  v_number := v_text::numeric;
  if v_number < 0 or v_number > 999999999 then
    raise exception using errcode = '22023', message = 'El precio está fuera del rango permitido.';
  end if;
  return v_text;
end;
$$;

create function private.mostrador_product(p_value jsonb, p_owner uuid, p_business uuid, p_draft boolean default false)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_id text; v_kind text; v_price_type text; v_availability text;
  v_price text := ''; v_max text := ''; v_visible boolean := true;
  v_photos jsonb; v_photo jsonb; v_result_photos jsonb := '[]'::jsonb; v_ref text; v_photo_name text;
begin
  if pg_catalog.jsonb_typeof(p_value) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'Revisa el formato de la publicación.';
  end if;
  v_id := private.mostrador_text(p_value, 'id', 80, not p_draft);
  if v_id <> '' and v_id !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception using errcode = '22023', message = 'El identificador de la publicación no es válido.';
  end if;
  v_kind := coalesce(nullif(private.mostrador_text(p_value, 'kind', 20), ''), 'product');
  v_price_type := coalesce(nullif(private.mostrador_text(p_value, 'priceType', 20), ''), 'fixed');
  v_availability := coalesce(nullif(private.mostrador_text(p_value, 'availability', 20), ''), 'available');
  if v_kind not in ('product', 'service') or v_price_type not in ('fixed', 'from', 'range', 'quote') or v_availability not in ('available', 'order', 'unavailable') then
    raise exception using errcode = '22023', message = 'Revisa el tipo, precio o disponibilidad de la publicación.';
  end if;
  if p_value ? 'visible' then
    if pg_catalog.jsonb_typeof(p_value -> 'visible') <> 'boolean' then
      raise exception using errcode = '22023', message = 'Revisa la visibilidad de la publicación.';
    end if;
    v_visible := (p_value ->> 'visible')::boolean;
  end if;
  if p_draft then
    v_price := private.mostrador_price(p_value, 'price', true);
    v_max := private.mostrador_price(p_value, 'priceMax', true);
  elsif v_price_type <> 'quote' then
    v_price := private.mostrador_price(p_value, 'price', false);
    if v_price_type = 'range' then
      v_max := private.mostrador_price(p_value, 'priceMax', false);
      if v_max::numeric < v_price::numeric then
        raise exception using errcode = '22023', message = 'El precio máximo debe ser igual o mayor que el mínimo.';
      end if;
    end if;
  end if;
  v_photos := coalesce(p_value -> 'photos', '[]'::jsonb);
  if pg_catalog.jsonb_typeof(v_photos) <> 'array' then
    raise exception using errcode = '22023', message = 'Revisa las fotos de la publicación.';
  end if;
  if pg_catalog.jsonb_array_length(v_photos) > 6 or (not p_draft and pg_catalog.jsonb_array_length(v_photos) = 0) then
    raise exception using errcode = '22023', message = 'Cada publicación admite entre una y seis fotos.';
  end if;
  for v_photo in select value from pg_catalog.jsonb_array_elements(v_photos) loop
    if pg_catalog.jsonb_typeof(v_photo) <> 'object' then
      raise exception using errcode = '22023', message = 'Revisa el formato de la foto.';
    end if;
    v_ref := private.mostrador_media_ref(private.mostrador_text(v_photo, 'data', 600, true), p_owner, p_business);
    v_photo_name := coalesce(nullif(private.mostrador_text(v_photo, 'name', 180), ''), 'Foto');
    v_result_photos := v_result_photos || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('name', v_photo_name, 'data', v_ref));
  end loop;
  return pg_catalog.jsonb_build_object(
    'id', v_id, 'kind', v_kind, 'name', private.mostrador_text(p_value, 'name', 100, not p_draft),
    'description', private.mostrador_text(p_value, 'description', 1200),
    'category', private.mostrador_text(p_value, 'category', 60),
    'priceType', v_price_type, 'price', v_price, 'priceMax', v_max,
    'measurements', private.mostrador_text(p_value, 'measurements', 150),
    'materials', private.mostrador_text(p_value, 'materials', 180),
    'details', private.mostrador_text(p_value, 'details', 800),
    'availability', v_availability, 'visible', v_visible, 'photos', v_result_photos,
    'updatedAt', pg_catalog.now()
  );
end;
$$;

create function private.mostrador_products(p_value jsonb, p_owner uuid, p_business uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v_product jsonb; v_normalized jsonb; v_ids text[] := '{}'::text[]; v_result jsonb := '[]'::jsonb;
begin
  if pg_catalog.jsonb_typeof(p_value) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Revisa el formato del catálogo.';
  end if;
  if pg_catalog.jsonb_array_length(p_value) > 100 then
    raise exception using errcode = '22023', message = 'El catálogo admite hasta 100 productos o servicios.';
  end if;
  for v_product in select value from pg_catalog.jsonb_array_elements(p_value) loop
    v_normalized := private.mostrador_product(v_product, p_owner, p_business, false);
    if (v_normalized ->> 'id') = any(v_ids) then
      raise exception using errcode = '22023', message = 'Hay publicaciones con el mismo identificador.';
    end if;
    v_ids := pg_catalog.array_append(v_ids, v_normalized ->> 'id');
    v_result := v_result || pg_catalog.jsonb_build_array(v_normalized);
  end loop;
  return v_result;
end;
$$;

create function private.mostrador_public_settings(p_value jsonb)
returns jsonb language sql immutable security invoker set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'name', p_value -> 'name', 'tagline', p_value -> 'tagline', 'description', p_value -> 'description',
    'logo', p_value -> 'logo', 'cover', p_value -> 'cover', 'primaryColor', p_value -> 'primaryColor',
    'accentColor', p_value -> 'accentColor', 'catalogTitle', p_value -> 'catalogTitle', 'about', p_value -> 'about',
    'whatsapp', p_value -> 'whatsapp', 'email', p_value -> 'email', 'website', p_value -> 'website',
    'address', p_value -> 'address', 'hours', p_value -> 'hours',
    'socials', pg_catalog.jsonb_build_object('instagram', p_value #> '{socials,instagram}', 'facebook', p_value #> '{socials,facebook}',
      'tiktok', p_value #> '{socials,tiktok}', 'youtube', p_value #> '{socials,youtube}')
  );
$$;

create function private.mostrador_public_product(p_value jsonb)
returns jsonb language sql immutable security invoker set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p_value -> 'id', 'kind', p_value -> 'kind', 'name', p_value -> 'name',
    'description', p_value -> 'description', 'category', p_value -> 'category', 'priceType', p_value -> 'priceType',
    'price', p_value -> 'price', 'priceMax', p_value -> 'priceMax', 'measurements', p_value -> 'measurements',
    'materials', p_value -> 'materials', 'details', p_value -> 'details', 'availability', p_value -> 'availability',
    'visible', true, 'photos', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('name', photo -> 'name', 'data', photo -> 'data'))
      from pg_catalog.jsonb_array_elements(coalesce(p_value -> 'photos', '[]'::jsonb)) photo), '[]'::jsonb)
  );
$$;

create function public.create_business(p_name text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_owner uuid := auth.uid(); v_id uuid; v_name text; v_slug text; v_time timestamptz := pg_catalog.now(); v_settings jsonb; v_draft jsonb;
begin
  if v_owner is null then raise exception using errcode = '42501', message = 'Inicia sesión para crear un negocio.'; end if;
  v_name := private.mostrador_text(pg_catalog.jsonb_build_object('name', p_name), 'name', 100, true);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mostrador:owner:' || v_owner::text, 0));
  if (select pg_catalog.count(*) from public.businesses b where b.owner_id = v_owner) >= 10 then
    raise exception using errcode = '22023', message = 'Tu cuenta admite hasta 10 negocios.';
  end if;
  v_id := pg_catalog.gen_random_uuid();
  v_slug := pg_catalog.btrim(pg_catalog.left(pg_catalog.lower(pg_catalog.regexp_replace(v_name, '[^A-Za-z0-9]+', '-', 'g')), 48), '-');
  if v_slug = '' then v_slug := 'negocio'; end if;
  v_slug := v_slug || '-' || pg_catalog.left(pg_catalog.replace(v_id::text, '-', ''), 12);
  v_settings := private.mostrador_settings(pg_catalog.jsonb_build_object('name', v_name), v_owner, v_id);
  v_draft := private.mostrador_product('{}'::jsonb, v_owner, v_id, true);
  insert into public.businesses(id, owner_id, name, slug, published, settings_json, products_json, draft_json, created_at, updated_at)
    values(v_id, v_owner, v_name, v_slug, true, v_settings, '[]'::jsonb, v_draft, v_time, v_time);
  return pg_catalog.jsonb_build_object('id', v_id, 'name', v_name, 'slug', v_slug, 'createdAt', v_time, 'published', true);
end;
$$;

create function public.save_business_records(p_business_id uuid, p_entries jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid(); v_business public.businesses%rowtype;
  v_entry jsonb; v_key text; v_seen text[] := '{}'::text[];
  v_settings jsonb; v_products jsonb; v_draft jsonb;
begin
  if v_owner is null then raise exception using errcode = '42501', message = 'Inicia sesión para guardar los cambios.'; end if;
  select * into v_business from public.businesses b where b.id = p_business_id and b.owner_id = v_owner for update;
  if not found then raise exception using errcode = 'P0002', message = 'No encontramos ese negocio.'; end if;
  if pg_catalog.jsonb_typeof(p_entries) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Revisa los datos que quieres guardar.';
  end if;
  if pg_catalog.jsonb_array_length(p_entries) not between 1 and 3 or pg_catalog.octet_length(p_entries::text) > 2097152 then
    raise exception using errcode = '22023', message = 'Los datos enviados son demasiado grandes o no tienen un formato válido.';
  end if;
  v_settings := v_business.settings_json; v_products := v_business.products_json; v_draft := v_business.draft_json;
  for v_entry in select value from pg_catalog.jsonb_array_elements(p_entries) loop
    if pg_catalog.jsonb_typeof(v_entry) <> 'array' then
      raise exception using errcode = '22023', message = 'Revisa los registros que quieres actualizar.';
    end if;
    if pg_catalog.jsonb_array_length(v_entry) <> 2 or pg_catalog.jsonb_typeof(v_entry -> 0) <> 'string' then
      raise exception using errcode = '22023', message = 'Revisa los registros que quieres actualizar.';
    end if;
    v_key := v_entry ->> 0;
    if v_key not in ('settings', 'products', 'draft') or v_key = any(v_seen) then
      raise exception using errcode = '22023', message = 'Sólo puedes actualizar los datos, productos o borrador de este negocio.';
    end if;
    v_seen := pg_catalog.array_append(v_seen, v_key);
    case v_key
      when 'settings' then v_settings := private.mostrador_settings(v_entry -> 1, v_owner, p_business_id);
      when 'products' then v_products := private.mostrador_products(v_entry -> 1, v_owner, p_business_id);
      when 'draft' then v_draft := private.mostrador_product(v_entry -> 1, v_owner, p_business_id, true);
    end case;
  end loop;
  update public.businesses set name = v_settings ->> 'name', settings_json = v_settings, products_json = v_products,
    draft_json = v_draft, updated_at = pg_catalog.now() where id = p_business_id and owner_id = v_owner;
  return pg_catalog.jsonb_build_object(
    'business', pg_catalog.jsonb_build_object('id', v_business.id, 'name', v_settings ->> 'name', 'slug', v_business.slug,
      'createdAt', v_business.created_at, 'published', v_business.published),
    'settings', v_settings, 'products', v_products, 'draft', v_draft
  );
end;
$$;

create function public.get_public_catalog(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_business public.businesses%rowtype; v_products jsonb;
begin
  if p_slug is null or pg_catalog.char_length(p_slug) > 100 or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception using errcode = 'P0002', message = 'No encontramos ese catálogo.';
  end if;
  select * into v_business from public.businesses b where b.slug = p_slug and b.published = true;
  if not found then raise exception using errcode = 'P0002', message = 'No encontramos ese catálogo.'; end if;
  select coalesce(pg_catalog.jsonb_agg(private.mostrador_public_product(product)), '[]'::jsonb) into v_products
    from pg_catalog.jsonb_array_elements(v_business.products_json) product where product -> 'visible' = 'true'::jsonb;
  return pg_catalog.jsonb_build_object('business', pg_catalog.jsonb_build_object('id', v_business.id, 'name', v_business.name, 'slug', v_business.slug),
    'settings', private.mostrador_public_settings(v_business.settings_json), 'products', v_products);
end;
$$;

-- Policy helpers are deliberately private. They cannot return records or be
-- reached through the exposed public Data API schema.
create function private.mostrador_media_owned(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid(); v_business uuid;
begin
  if v_owner is null or not private.mostrador_media_path_valid(p_name)
     or pg_catalog.split_part(p_name, '/', 1) <> v_owner::text then return false; end if;
  v_business := pg_catalog.split_part(p_name, '/', 2)::uuid;
  return exists(select 1 from public.businesses b where b.id = v_business and b.owner_id = v_owner);
end;
$$;

create function private.safe_media_visible(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_business public.businesses%rowtype; v_ref text;
begin
  if not private.mostrador_media_path_valid(p_name) then return false; end if;
  select * into v_business from public.businesses b
    where b.id = pg_catalog.split_part(p_name, '/', 2)::uuid
      and b.owner_id = pg_catalog.split_part(p_name, '/', 1)::uuid and b.published = true;
  if not found then return false; end if;
  v_ref := 'storage:catalog-media/' || p_name;
  if v_business.settings_json ->> 'logo' = v_ref or v_business.settings_json ->> 'cover' = v_ref then return true; end if;
  return exists (
    select 1 from pg_catalog.jsonb_array_elements(v_business.products_json) product,
      lateral pg_catalog.jsonb_array_elements(coalesce(product -> 'photos', '[]'::jsonb)) photo
    where product -> 'visible' = 'true'::jsonb and photo ->> 'data' = v_ref
  );
end;
$$;

create function private.mostrador_media_can_insert(p_name text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null or not private.mostrador_media_owned(p_name) then return false; end if;
  -- A transaction-level owner lock serializes concurrent quota checks. This
  -- helper is VOLATILE so its count observes the state after acquiring the lock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mostrador:owner:' || v_owner::text, 0));
  return (select pg_catalog.count(*) from storage.objects o where o.bucket_id = 'catalog-media'
    and pg_catalog.split_part(o.name, '/', 1) = v_owner::text) < 200;
end;
$$;

create function private.mostrador_media_can_delete(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and private.mostrador_media_path_valid(p_name)
    and pg_catalog.split_part(p_name, '/', 1) = auth.uid()::text;
$$;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values('catalog-media', 'catalog-media', false, 2097152, array['image/png', 'image/jpeg', 'image/webp']::text[])
  on conflict(id) do update set public = false, file_size_limit = 2097152,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']::text[];

-- Restrictive guards keep this bucket closed even if an older broad policy
-- exists for other buckets. Other buckets retain their existing policy behavior.
create policy mostrador_media_read_guard on storage.objects as restrictive
  for select to anon, authenticated using (
    bucket_id <> 'catalog-media' or private.mostrador_media_owned(name) or private.safe_media_visible(name)
  );
create policy mostrador_media_read on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'catalog-media' and (private.mostrador_media_owned(name) or private.safe_media_visible(name))
  );
create policy mostrador_media_insert_guard on storage.objects as restrictive
  for insert to anon, authenticated with check (bucket_id <> 'catalog-media' or private.mostrador_media_can_insert(name));
create policy mostrador_media_insert on storage.objects
  for insert to authenticated with check (bucket_id = 'catalog-media' and private.mostrador_media_can_insert(name));
create policy mostrador_media_delete_guard on storage.objects as restrictive
  for delete to anon, authenticated using (bucket_id <> 'catalog-media' or private.mostrador_media_can_delete(name));
create policy mostrador_media_delete on storage.objects
  for delete to authenticated using (bucket_id = 'catalog-media' and private.mostrador_media_can_delete(name));
create policy mostrador_media_update_guard on storage.objects as restrictive
  for update to anon, authenticated using (bucket_id <> 'catalog-media') with check (bucket_id <> 'catalog-media');

revoke all on function private.mostrador_text(jsonb,text,integer,boolean) from public, anon, authenticated;
revoke all on function private.mostrador_url(text,text) from public, anon, authenticated;
revoke all on function private.mostrador_media_path_valid(text) from public, anon, authenticated;
revoke all on function private.mostrador_media_ref(text,uuid,uuid) from public, anon, authenticated;
revoke all on function private.mostrador_settings(jsonb,uuid,uuid) from public, anon, authenticated;
revoke all on function private.mostrador_price(jsonb,text,boolean) from public, anon, authenticated;
revoke all on function private.mostrador_product(jsonb,uuid,uuid,boolean) from public, anon, authenticated;
revoke all on function private.mostrador_products(jsonb,uuid,uuid) from public, anon, authenticated;
revoke all on function private.mostrador_public_settings(jsonb) from public, anon, authenticated;
revoke all on function private.mostrador_public_product(jsonb) from public, anon, authenticated;
revoke all on function private.mostrador_media_owned(text) from public, anon, authenticated;
revoke all on function private.safe_media_visible(text) from public, anon, authenticated;
revoke all on function private.mostrador_media_can_insert(text) from public, anon, authenticated;
revoke all on function private.mostrador_media_can_delete(text) from public, anon, authenticated;
grant execute on function private.mostrador_media_owned(text), private.safe_media_visible(text),
  private.mostrador_media_can_insert(text), private.mostrador_media_can_delete(text) to anon, authenticated;

revoke all on function public.create_business(text) from public, anon, authenticated;
revoke all on function public.save_business_records(uuid,jsonb) from public, anon, authenticated;
revoke all on function public.get_public_catalog(text) from public, anon, authenticated;
grant execute on function public.create_business(text), public.save_business_records(uuid,jsonb) to authenticated;
grant execute on function public.get_public_catalog(text) to anon, authenticated;

commit;

