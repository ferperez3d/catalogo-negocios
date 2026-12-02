# Supabase configuration for Mostrador

The selected project already has `migrations/202611300001_mostrador.sql` and `migrations/20261202011628_profile_and_approved_accounts.sql` applied. Do not replay them. The current confirmed owner was bootstrapped as an enabled account and platform administrator. No personal bootstrap email or user ID belongs in committed SQL.

For a fresh project, apply the initial migration first. Apply the access migration atomically, replacing `-- PLATFORM_ADMIN_BOOTSTRAP` only in the deployment copy with email-based inserts selecting an existing confirmed Auth user. The migration aborts before changing access rules if no confirmed, approved administrator exists. It creates no Auth users and sends no messages.

## Authentication and client configuration

- Intended access is Google plus the application's approved-email list. There is no signup, password-recovery or password-change UI. `/recuperar` is a legacy entry point displaying the same login view.
- Live configuration checked on 2026-12-01 (Mexico City): `external.google=true`, `external.email=false`. The owner confirmed real Google OAuth with two approved accounts, retention of the original business, and creation/publication of a second business with a product and a service. Aggregate SQL checks confirmed two Google identities and two separate owners. Read-only role simulations with both real UIDs returned only each owner's business; forged administrative metadata did not grant the second account admin access. The temporary password form is not shown with Google enabled. These user-confirmed browser journeys and SQL role checks are separate from the mocked access tests.
- Configure the client's Supabase project URL and publishable/anonymous client key through the build environment. A publishable client key is not an administrator credential; database and Storage access is enforced by the policies in this migration.
- Never put a `service_role` key, database password, or database connection string in browser code, committed files, Cloudflare Pages client environment variables, or screenshots.
- The site uses Supabase identities directly. It does not depend on ChatGPT login, SIWC, Cloudflare D1, or R2.

### Google setup and activation status

Create a Google OAuth web client. Its authorized redirect URI is `https://xmigcrwsttukaqbexkct.supabase.co/auth/v1/callback`. Configure its client ID and secret in Supabase Authentication's Google provider, never in VITE variables. Keep the production Site URL `https://mostrador-ferperez3d.pages.dev` and allow `https://mostrador-ferperez3d.pages.dev/panel` as the application's return URL. Local testing may additionally allow `http://127.0.0.1:5175/panel`.

The client requests Google account selection and uses PKCE. Provider setup and two approved Google logins have been completed and confirmed by the owner, including a new business's first publication. The owner also confirmed enabling the Before User Created hook. Email/password has been disabled after successful Google login. The audit did not create another unapproved account to exercise signup rejection. Do not present mocked two-owner tests or SQL role simulations as browser OAuth sessions. [Official Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

### Approved accounts and administrators

`private.allowed_accounts` stores normalized unique emails, `enabled` and `created_at`. `private.platform_admins` stores administrator Auth user IDs. Both are private with RLS and no client table grants. Authorization reads the confirmed email from `auth.users` by `auth.uid()`, never editable user metadata or the email claim of an older JWT.

```js
supabase.rpc('get_account_access');
// -> { email, allowed, isAdmin }, authenticated caller's own status only
supabase.rpc('list_allowed_accounts');
// -> [{ email, enabled, createdAt, isAdmin }], approved administrators only
supabase.rpc('set_account_access', {p_email: email, p_enabled: true});
// -> { email, enabled, createdAt, isAdmin }, approved administrators only
```

`/accesos` is administrator-only. Adding an email approves access; it does not create an Auth user, business, administrator role or invitation email. An administrator cannot disable their own access. Disabling an account blocks new private operations while leaving its published catalogues available. Approval does not change `owner_id`: users manage only their own businesses, including when Google is used.

### Before User Created hook: owner-confirmed activation

In Supabase **Authentication → Hooks → Before User Created**, choose the Postgres function `public.mostrador_before_user_created`. Its URI is `pg-functions://postgres/public/mostrador_before_user_created`. The function reads `event.user.email`, returns `{}` for enabled emails, or `{"error":{"http_code":403,"message":"El acceso está disponible sólo para correos autorizados."}}` otherwise. It runs as INVOKER; only `supabase_auth_admin` can execute it and read the allowlist through its dedicated policy. Client roles and `service_role` cannot invoke this hook.

The owner confirmed this hook is enabled. The audit verified the function and restricted permissions but could not read the activation setting through the available API and did not provoke an unapproved signup. If the hook is disabled in future, it will no longer prevent an unapproved Auth row from being created through Auth endpoints; the application's RPC/RLS gates still deny that account private access. Enabling the hook sends no emails. [Official hook contract](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook).

## Data contract

`public.businesses` columns: `id uuid`, `owner_id uuid`, `name text`, `slug text unique`, `published boolean`, `settings_json jsonb`, `products_json jsonb`, `draft_json jsonb`, `created_at timestamptz`, `updated_at timestamptz`.

Confirmed, approved users can select only rows whose `owner_id = auth.uid()`. A restrictive approval policy supplements the owner policy. Anonymous users cannot read the table. Neither client role has direct insert, update, or delete permissions. Creation and save RPCs check approval, derive the owner from `auth.uid()` and never accept an owner identifier from the client. The anonymous published-catalogue RPC remains available independently of approval.

```js
// A list for the signed-in owner. RLS supplies the ownership boundary.
supabase.from('businesses')
  .select('id,owner_id,name,slug,published,created_at,updated_at')
  .order('created_at', { ascending: true });

// Create: returned data is a plain metadata object, not { business: ... }.
supabase.rpc('create_business', { p_name: 'Nombre del negocio' });
// -> { id, name, slug, createdAt, published: true }

// Read one private row, including its settings, products and draft.
supabase.from('businesses').select('*').eq('id', businessId).single();

// Save one to three distinct record keys atomically. No global/profile keys.
supabase.rpc('save_business_records', {
  p_business_id: businessId,
  p_entries: [['settings', settings], ['products', products], ['draft', draft]]
});
// -> { business: { id,name,slug,createdAt,published }, settings,products,draft }

// Public access deliberately returns no owner id, draft or private table row.
supabase.rpc('get_public_catalog', { p_slug: businessSlug });
// -> { business: { id,name,slug }, settings, products: visibleProducts }
```

Every approved account can create up to ten businesses. Each starts published with an empty catalogue and an empty WhatsApp field. Renaming updates the name and leaves the shareable slug stable. The API has no whole-business delete or publish/unpublish RPC; add these in a later migration rather than granting direct table writes.

Settings are reduced to these public fields: `name`, `tagline`, `description`, `logo`, `cover`, `primaryColor`, `accentColor`, `catalogTitle`, `about`, `whatsapp`, `email`, `website`, `address`, `hours`, and `socials.{instagram,facebook,tiktok,youtube}`. Optional fields use empty strings. Colours must be six-digit hex values. Social links require HTTPS and the corresponding platform's domain or subdomain. Website links use HTTP or HTTPS without embedded credentials.

Additional optional texts are `headerNote`, `heroEyebrow`, `aboutTitle`, `contactTitle` and `socialTitle` (80 characters each), plus `footerNote` (160). `weeklyHours` is null or `{version:1,days:[{day,open,start,end}],note}`: exactly seven unique days, Sunday=0 through Saturday=6, boolean `open`, and `HH:MM` times. Closed days clear their times; open start/end must differ. Overnight hours are allowed. The note is at most 120 characters. Valid structured hours generate the legacy `hours` text within 400 characters. Null/absent structured hours retain legacy text; malformed structured values are rejected. Partial settings saves preserve omitted existing keys, while explicit empty strings or null clear the supplied values.

Product records use `id`, `kind`, `name`, `description`, `category`, `priceType`, `price`, `priceMax`, `measurements`, `materials`, `details`, `availability`, `visible`, `photos:[{name,data}]` and a server-generated `updatedAt`. Product IDs are bounded strings, unique within the catalogue. Saved products require a name and one to six images. There are up to 100 products per business. Prices are nonnegative, at most 999999999 and have up to two decimals; ranges must be ordered. `quote` clears amounts. A draft may be incomplete, with no name or photos and unfinished price text, while retaining the same field and image-reference limits.

`save_business_records` locks the owned business row and validates all submitted records before updating any of them. Unknown setting/product fields are not persisted. Owner-only and global fields are not accepted as record keys. The records request must be at most 2 MiB after JSON serialization; actual images must be uploaded first.

## Private image Storage

The bucket `catalog-media` is private, accepts `image/png`, `image/jpeg`, and `image/webp`, and has a 2 MiB file limit. Compress/resize images in the browser before upload. Use a new filename for each upload and `upsert: false`; update/overwrite/move operations in this bucket are denied to browser roles.

Object names and persisted references:

```text
OWNER_UUID/BUSINESS_UUID/FILE_UUID.png
storage:catalog-media/OWNER_UUID/BUSINESS_UUID/FILE_UUID.png
```

Allowed extensions are `.png`, `.jpg`, `.jpeg`, and `.webp`; UUIDs are lowercase. The owner and business components must match the signed-in user and a business owned by that user. `save_business_records` checks that referenced objects already exist in the bucket and belong to the current business. It rejects data URLs, arbitrary HTTP image URLs, references to other owners, and references to another business of the same owner.

Each owner may store up to 200 files across their businesses, including logos, covers and unused uploads. The insert policy serializes quota checks with a transaction-level owner lock. Deleting unused objects through the Storage API releases space in that quota; removing a JSON reference alone does not delete its file. The table's 100-product limit does not imply 600 available image slots: the 200-file account quota also applies.

Approved signed-in owners can read all their business files. Upload and delete helpers also check approval. Anonymous visitors can obtain signed image URLs only when a published business currently references the object in `settings.logo`, `settings.cover`, or the photos of a visible product. Draft-only and hidden-product files have no anonymous read access. Use:

```js
supabase.storage.from('catalog-media').createSignedUrls(objectPaths, 60);
```

Persist the `storage:...` references, never signed URLs. Refresh signed URLs when they expire. Supabase checks access when issuing a signed URL; a URL already issued remains usable until its 60-second expiry even if the publication is subsequently hidden. Hiding prevents new anonymous signatures. Deleting the object invalidates its existing URLs.

Restrictive Storage guards protect this bucket even if a broader permissive policy exists for another bucket. The migration leaves other buckets' policy behaviour unchanged. It does not inspect image bytes inside SQL: MIME and size restrictions are enforced by Supabase Storage, and the client must upload raster images with the matching type.

## Deployment and verification status

The migrations and administrator bootstrap are applied. Automated remote read/denial checks passed without creating Auth users or fixtures. The owner separately completed the authorized real second-account signup, business creation and product/service publication. The production build passed, as did 218 public catalogue checks, 33 route/header checks, 80 mocked administration checks (including the earlier 49), 10 image-refresh checks, 27 mocked access/admin checks and 38 validator/media checks. A prolonged live test preserved loaded images and the document across signature refresh. Read-only tests with two actual approved UIDs confirmed ownership and admin separation; these SQL role simulations are not OAuth browser sessions. The hook activation was confirmed manually and its unapproved-signup rejection was not exercised in production.

The second business's public catalogue also passed 25 real anonymous checks: one fixed-price product and one quote-only service, loaded photos, correct WhatsApp destination/message, back navigation and no overflow at 390/1440 px. No WhatsApp message was sent. Final aggregate inventory after the owner's uploads: two businesses, 14 visible records, 18 Storage objects totalling 3,882,354 bytes, 16 active media references totalling 3,790,322 bytes and 12,269,235 bytes for the database. Monthly billed egress was not measured.

The post-migration advisor checks completed. Remaining warnings concern intentional executable RPCs with server-side checks and unavailable leaked-password protection on this free plan. The email/password provider is currently disabled. No new table/policy warnings were reported. Reassess password protection if password access is offered in future.

`tests/security.sql` was cancelled before remote execution and must not run automatically in production: it contains temporary fixture writes/deletes. `tests/read-only.sql` inspects configuration without fixtures. Use an authorized development project for future two-owner behavioural and quota tests. Published-site checks must stay read-only unless actual account/data changes were explicitly authorized.

Cloudflare Pages uses Direct Upload; a GitHub push does not deploy automatically. Build and upload `dist` separately. The SPA fallback serves client routes without generic index rewrites. `_redirects` contains only the specific legacy-catalogue 302 to Lino & Luz; preserve that redirect when publishing. Public validation of this revision follows deployment.

Reference behaviour: [database functions](https://supabase.com/docs/guides/database/functions), [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security), [Storage access control](https://supabase.com/docs/guides/storage/security/access-control), [bucket restrictions](https://supabase.com/docs/guides/storage/buckets/creating-buckets), and [signed URLs](https://supabase.com/docs/guides/storage/serving/downloads).
