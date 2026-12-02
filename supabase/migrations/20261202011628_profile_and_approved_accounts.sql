-- Requires the initial Mostrador migration and Supabase Auth/Storage schemas.
-- Root creates the CLI migration filename and applies this as ONE transaction.
-- Replace the bootstrap marker ONLY in the deployment copy; never commit an
-- account email or user ID. An existing confirmed, approved admin is mandatory.
-- No Auth API, invitations, email delivery, owner transfer, or provider changes.
begin;

create schema if not exists private;
create table if not exists private.allowed_accounts (
  email text primary key check (
    email=pg_catalog.lower(pg_catalog.btrim(email)) and
    pg_catalog.char_length(email) between 3 and 254 and
    email ~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$'
  ),
  enabled boolean not null default true,
  created_at timestamptz not null default pg_catalog.now()
);
create table if not exists private.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now()
);
-- PLATFORM_ADMIN_BOOTSTRAP

-- Fail closed before changing any existing access rules if bootstrap was not
-- supplied. A retry with a previously bootstrapped admin remains idempotent.
do $$
begin
  if not exists (
    select 1 from private.platform_admins p
    join auth.users u on u.id=p.user_id
    join private.allowed_accounts a on a.email=pg_catalog.lower(pg_catalog.btrim(u.email))
    where u.email_confirmed_at is not null and a.enabled
  ) then
    raise exception using errcode='22023',message='Configura primero una cuenta de administración confirmada y autorizada.';
  end if;
end;
$$;

alter table private.allowed_accounts enable row level security;
alter table private.platform_admins enable row level security;
revoke all on table private.allowed_accounts,private.platform_admins from public,anon,authenticated,supabase_auth_admin;
-- The Auth hook uses INVOKER privileges, not postgres privileges.
grant usage on schema private,public to supabase_auth_admin;
grant select on table private.allowed_accounts to supabase_auth_admin;
-- New policy; no existing objects are removed.
create policy mostrador_hook_allowlist_read on private.allowed_accounts
  for select to supabase_auth_admin using (true);

create or replace function private.mostrador_access_email(p_email text)
returns text language plpgsql immutable security invoker set search_path='' as $$
declare v_email text:=pg_catalog.lower(pg_catalog.btrim(p_email)); v_local text;
begin
  if v_email is null or pg_catalog.char_length(v_email)>254 or
     v_email !~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' then
    raise exception using errcode='22023',message='Escribe un correo electrónico válido.';
  end if;
  v_local:=pg_catalog.split_part(v_email,'@',1);
  if pg_catalog.char_length(v_local)>64 or pg_catalog.left(v_local,1)='.' or
     pg_catalog.right(v_local,1)='.' or pg_catalog.strpos(v_local,'..')>0 then
    raise exception using errcode='22023',message='Escribe un correo electrónico válido.';
  end if;
  return v_email;
end;
$$;

-- Email is read fresh from the verified Auth row. User metadata and the email
-- claim in an old JWT cannot grant or retain approval after a change/revocation.
create or replace function private.account_email()
returns text language sql stable security definer set search_path='' as $$
  select pg_catalog.lower(pg_catalog.btrim(u.email)) from auth.users u
  where u.id=(select auth.uid()) and u.email_confirmed_at is not null and u.email is not null;
$$;
create or replace function private.account_is_allowed()
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from auth.users u join private.allowed_accounts a
      on a.email=pg_catalog.lower(pg_catalog.btrim(u.email))
    where u.id=(select auth.uid()) and u.email_confirmed_at is not null and a.enabled
  );
$$;
create or replace function private.account_is_admin()
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from private.platform_admins p join auth.users u on u.id=p.user_id
    where p.user_id=(select auth.uid()) and u.email_confirmed_at is not null
  );
$$;

create or replace function public.get_account_access()
returns jsonb language sql stable security definer set search_path='' as $$
  select pg_catalog.jsonb_build_object('email',private.account_email(),
    'allowed',private.account_is_allowed(),'isAdmin',private.account_is_admin());
$$;

create or replace function public.list_allowed_accounts()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_rows jsonb;
begin
  if not private.account_is_allowed() or not private.account_is_admin() then
    raise exception using errcode='42501',message='Sólo la administración puede consultar las cuentas autorizadas.';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'email',a.email,'enabled',a.enabled,'createdAt',a.created_at,
    'isAdmin',exists(select 1 from private.platform_admins p join auth.users u on u.id=p.user_id
      where pg_catalog.lower(pg_catalog.btrim(u.email))=a.email and u.email_confirmed_at is not null)
  ) order by a.email),'[]'::jsonb) into v_rows from private.allowed_accounts a;
  return v_rows;
end;
$$;

create or replace function public.set_account_access(p_email text,p_enabled boolean)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_email text; v_created timestamptz; v_admin boolean;
begin
  if not private.account_is_allowed() or not private.account_is_admin() then
    raise exception using errcode='42501',message='Sólo la administración puede cambiar las cuentas autorizadas.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mostrador:allowed-accounts',0));
  if not private.account_is_allowed() or not private.account_is_admin() then
    raise exception using errcode='42501',message='No tienes permiso para cambiar las cuentas autorizadas.';
  end if;
  v_email:=private.mostrador_access_email(p_email);
  if p_enabled is null then raise exception using errcode='22023',message='Indica si el acceso está autorizado.'; end if;
  if not p_enabled and v_email=private.account_email() then
    raise exception using errcode='42501',message='No puedes desactivar tu propio acceso de administración.';
  end if;
  insert into private.allowed_accounts(email,enabled) values(v_email,p_enabled)
    on conflict(email) do update set enabled=excluded.enabled returning created_at into v_created;
  select exists(select 1 from private.platform_admins p join auth.users u on u.id=p.user_id
    where pg_catalog.lower(pg_catalog.btrim(u.email))=v_email and u.email_confirmed_at is not null) into v_admin;
  return pg_catalog.jsonb_build_object('email',v_email,'enabled',p_enabled,'createdAt',v_created,'isAdmin',v_admin);
end;
$$;

-- day=0 Sunday,1 Monday,...6 Saturday. Canonical storage sorts by day number;
-- the public legacy text below presents Monday through Sunday.
create or replace function private.mostrador_weekly_hours(p_value jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare v_day jsonb; v_days jsonb; v_seen integer[]:='{}'; v_number integer;
  v_open boolean; v_start text; v_end text; v_result jsonb:='[]'::jsonb; v_note text;
begin
  if p_value is null or p_value='null'::jsonb then return null; end if;
  if pg_catalog.jsonb_typeof(p_value) is distinct from 'object' or p_value->'version' is distinct from '1'::jsonb then
    raise exception using errcode='22023',message='Revisa la versión del horario semanal.';
  end if;
  v_days:=p_value->'days';
  if pg_catalog.jsonb_typeof(v_days) is distinct from 'array' then
    raise exception using errcode='22023',message='El horario debe incluir los siete días.';
  end if;
  if pg_catalog.jsonb_array_length(v_days)<>7 then
    raise exception using errcode='22023',message='El horario debe incluir los siete días una sola vez.';
  end if;
  v_note:=private.mostrador_text(p_value,'note',120);
  for v_day in select value from pg_catalog.jsonb_array_elements(v_days) loop
    if pg_catalog.jsonb_typeof(v_day) is distinct from 'object' or
       pg_catalog.jsonb_typeof(v_day->'day') is distinct from 'number' or
       (v_day->>'day') !~ '^[0-6]$' or
       pg_catalog.jsonb_typeof(v_day->'open') is distinct from 'boolean' then
      raise exception using errcode='22023',message='Revisa los días y su disponibilidad.';
    end if;
    v_number:=(v_day->>'day')::integer;
    if v_number=any(v_seen) then raise exception using errcode='22023',message='No repitas días en el horario.'; end if;
    v_seen:=pg_catalog.array_append(v_seen,v_number);
    v_open:=(v_day->>'open')::boolean;
    if v_open then
      v_start:=private.mostrador_text(v_day,'start',5,true);
      v_end:=private.mostrador_text(v_day,'end',5,true);
      if v_start !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or v_end !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or v_start=v_end then
        raise exception using errcode='22023',message='Usa horas distintas en formato HH:MM. Se permite terminar al día siguiente.';
      end if;
    else v_start:=''; v_end:='';
    end if;
    v_result:=v_result||pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('day',v_number,'open',v_open,'start',v_start,'end',v_end));
  end loop;
  select pg_catalog.jsonb_agg(item order by (item->>'day')::integer) into v_result
    from pg_catalog.jsonb_array_elements(v_result) item;
  return pg_catalog.jsonb_build_object('version',1,'days',v_result,'note',v_note);
end;
$$;

create or replace function private.mostrador_hours_from_weekly(p_value jsonb)
returns text language plpgsql immutable security invoker set search_path='' as $$
declare v_weekly jsonb:=private.mostrador_weekly_hours(p_value); v_day jsonb;
  v_labels text[]:=array['Dom','Lun','Mar','Mié','Jue','Vie','Sáb']; v_lines text[]:='{}'; v_line text; v_hours text;
begin
  if v_weekly is null then return null; end if;
  for v_day in select item from pg_catalog.jsonb_array_elements(v_weekly->'days') item
    order by (((item->>'day')::integer+6)%7) loop
    v_line:=v_labels[(v_day->>'day')::integer+1]||': ';
    if (v_day->>'open')::boolean then
      v_line:=v_line||(v_day->>'start')||'–'||(v_day->>'end')||
        case when (v_day->>'end')<(v_day->>'start') then ' (+1 día)' else '' end;
    else v_line:=v_line||'Cerrado'; end if;
    v_lines:=pg_catalog.array_append(v_lines,v_line);
  end loop;
  if coalesce(v_weekly->>'note','')<>'' then v_lines:=pg_catalog.array_append(v_lines,'Nota: '||(v_weekly->>'note')); end if;
  v_hours:=pg_catalog.array_to_string(v_lines,E'\n');
  if pg_catalog.char_length(v_hours)>400 then raise exception using errcode='22023',message='El horario es demasiado largo.'; end if;
  return v_hours;
end;
$$;

create or replace function private.mostrador_settings(p_value jsonb, p_owner uuid, p_business uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_name text; v_phone_raw text; v_phone text; v_email text;
  v_primary text; v_accent text; v_socials jsonb; v_weekly jsonb; v_hours text;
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
  v_weekly := private.mostrador_weekly_hours(p_value -> 'weeklyHours');
  v_hours := case when v_weekly is not null then private.mostrador_hours_from_weekly(v_weekly)
    else private.mostrador_text(p_value, 'hours', 400) end;
  return pg_catalog.jsonb_build_object(
    'name', v_name,
    'headerNote', private.mostrador_text(p_value, 'headerNote', 80),
    'heroEyebrow', private.mostrador_text(p_value, 'heroEyebrow', 80),
    'aboutTitle', private.mostrador_text(p_value, 'aboutTitle', 80),
    'contactTitle', private.mostrador_text(p_value, 'contactTitle', 80),
    'socialTitle', private.mostrador_text(p_value, 'socialTitle', 80),
    'footerNote', private.mostrador_text(p_value, 'footerNote', 160),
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
    'hours', v_hours, 'weeklyHours', v_weekly,
    'socials', pg_catalog.jsonb_build_object(
      'instagram', private.mostrador_url(private.mostrador_text(v_socials, 'instagram', 500), 'instagram'),
      'facebook', private.mostrador_url(private.mostrador_text(v_socials, 'facebook', 500), 'facebook'),
      'tiktok', private.mostrador_url(private.mostrador_text(v_socials, 'tiktok', 500), 'tiktok'),
      'youtube', private.mostrador_url(private.mostrador_text(v_socials, 'youtube', 500), 'youtube')
    )
  );
end;
$$;
create or replace function private.mostrador_public_settings(p_value jsonb)
returns jsonb language sql immutable security invoker set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'headerNote', p_value -> 'headerNote', 'heroEyebrow', p_value -> 'heroEyebrow',
    'aboutTitle', p_value -> 'aboutTitle', 'contactTitle', p_value -> 'contactTitle',
    'socialTitle', p_value -> 'socialTitle', 'footerNote', p_value -> 'footerNote',
    'weeklyHours', p_value -> 'weeklyHours',
    'name', p_value -> 'name', 'tagline', p_value -> 'tagline', 'description', p_value -> 'description',
    'logo', p_value -> 'logo', 'cover', p_value -> 'cover', 'primaryColor', p_value -> 'primaryColor',
    'accentColor', p_value -> 'accentColor', 'catalogTitle', p_value -> 'catalogTitle', 'about', p_value -> 'about',
    'whatsapp', p_value -> 'whatsapp', 'email', p_value -> 'email', 'website', p_value -> 'website',
    'address', p_value -> 'address', 'hours', p_value -> 'hours',
    'socials', pg_catalog.jsonb_build_object('instagram', p_value #> '{socials,instagram}', 'facebook', p_value #> '{socials,facebook}',
      'tiktok', p_value #> '{socials,tiktok}', 'youtube', p_value #> '{socials,youtube}')
  );
$$;
create or replace function public.create_business(p_name text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_owner uuid := auth.uid(); v_id uuid; v_name text; v_slug text; v_time timestamptz := pg_catalog.now(); v_settings jsonb; v_draft jsonb;
begin
  if v_owner is null then raise exception using errcode = '42501', message = 'Inicia sesión para crear un negocio.'; end if;
  if not private.account_is_allowed() then raise exception using errcode='42501', message='Tu cuenta no tiene acceso autorizado.'; end if;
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
create or replace function public.save_business_records(p_business_id uuid, p_entries jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid(); v_business public.businesses%rowtype;
  v_entry jsonb; v_key text; v_seen text[] := '{}'::text[];
  v_settings jsonb; v_products jsonb; v_draft jsonb;
begin
  if v_owner is null then raise exception using errcode = '42501', message = 'Inicia sesión para guardar los cambios.'; end if;
  if not private.account_is_allowed() then raise exception using errcode='42501', message='Tu cuenta no tiene acceso autorizado.'; end if;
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
      when 'settings' then
        if pg_catalog.jsonb_typeof(v_entry -> 1) is distinct from 'object' then
          raise exception using errcode='22023',message='Revisa los datos del negocio.';
        end if;
        -- Additive settings preserve omitted old/new keys; explicit empty text
        -- or weeklyHours:null still clears those individual values.
        v_settings := private.mostrador_settings(v_settings || (v_entry -> 1), v_owner, p_business_id);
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
create or replace function private.mostrador_media_owned(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid := auth.uid(); v_business uuid;
begin
  if v_owner is null or not private.account_is_allowed() or not private.mostrador_media_path_valid(p_name)
     or pg_catalog.split_part(p_name, '/', 1) <> v_owner::text then return false; end if;
  v_business := pg_catalog.split_part(p_name, '/', 2)::uuid;
  return exists(select 1 from public.businesses b where b.id = v_business and b.owner_id = v_owner);
end;
$$;
create or replace function private.mostrador_media_can_delete(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.account_is_allowed() and auth.uid() is not null and private.mostrador_media_path_valid(p_name)
    and pg_catalog.split_part(p_name, '/', 1) = auth.uid()::text;
$$;

-- Preserve the existing owner policy and add an approval guard.
create policy mostrador_business_approved_read_guard on public.businesses as restrictive
  for select to authenticated using ((select private.account_is_allowed()));

-- Official Before User Created contract: event.user.email is the incoming email;
-- the user does not exist in auth.users yet. {} allows, error.http_code rejects.
-- The hook is INVOKER and can only read the allowlist using Auth's own DB role.
create or replace function public.mostrador_before_user_created(event jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_email text;
begin
  if pg_catalog.jsonb_typeof(event->'user'->'email')='string' then
    v_email:=pg_catalog.lower(pg_catalog.btrim(event->'user'->>'email'));
    if exists(select 1 from private.allowed_accounts a where a.email=v_email and a.enabled) then
      return '{}'::jsonb;
    end if;
  end if;
  return pg_catalog.jsonb_build_object('error',pg_catalog.jsonb_build_object(
    'http_code',403,'message','El acceso está disponible sólo para correos autorizados.'));
end;
$$;

revoke all on function private.mostrador_access_email(text),private.account_email(),private.account_is_allowed(),private.account_is_admin(),
  private.mostrador_weekly_hours(jsonb),private.mostrador_hours_from_weekly(jsonb) from public,anon,authenticated;
-- Only this boolean is needed by the authenticated restrictive table policy.
grant execute on function private.account_is_allowed() to authenticated;
revoke all on function public.get_account_access(),public.list_allowed_accounts(),public.set_account_access(text,boolean) from public,anon,authenticated;
grant execute on function public.get_account_access(),public.list_allowed_accounts(),public.set_account_access(text,boolean) to authenticated;
revoke all on function public.mostrador_before_user_created(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.mostrador_before_user_created(jsonb) to supabase_auth_admin;
-- Restate the original grants after replacing existing implementations.
revoke all on function private.mostrador_settings(jsonb,uuid,uuid),private.mostrador_public_settings(jsonb) from public,anon,authenticated;
revoke all on function public.create_business(text),public.save_business_records(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.create_business(text),public.save_business_records(uuid,jsonb) to authenticated;
revoke all on function private.mostrador_media_owned(text),private.mostrador_media_can_delete(text) from public,anon,authenticated;
grant execute on function private.mostrador_media_owned(text),private.mostrador_media_can_delete(text) to anon,authenticated;

commit;

-- Manual activation AFTER bootstrap/access checks and UI deployment:
-- Dashboard > Authentication > Hooks > Before User Created > Postgres function
-- public.mostrador_before_user_created. URI:
-- pg-functions://postgres/public/mostrador_before_user_created
-- Local config: [auth.hook.before_user_created], enabled=true, same uri.
-- Google OAuth provider/client/redirect configuration remains a separate step.
-- Docs: https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook
--       https://supabase.com/docs/guides/auth/auth-hooks
--
-- Bounded checks to run separately (no users, invitations or messages):
-- * Read has_function_privilege for hook: auth_admin=true; anon/auth=false.
-- * Hook with {user:{email:'not-approved@example.invalid'}} -> error.http_code403.
-- * Approved unconfirmed users -> allowed=false; metadata.email cannot override.
-- * Admin self-disable ->42501; ordinary allowlisted users cannot list/change.
-- * Weekly null keeps legacy hours; duplicate/missing days and equal times reject.
-- * Overnight is retained; closed clears times; note121 chars rejects.
-- * Anonymous published DTO/media remain readable; unapproved private writes deny.

