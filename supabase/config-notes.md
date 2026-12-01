# Supabase configuration for Mostrador

Apply `migrations/202611300001_mostrador.sql` with the project's migration role before deploying the web client. It creates no users and contains no credentials or sample business data. This migration is intended for a dedicated Mostrador project and must be tested against the selected Supabase project before production use.

## Authentication and client configuration

- Enable Supabase email/password authentication. Keep email verification enabled and configure the production site URL and approved authentication redirect URLs for the Cloudflare Pages domain and any custom domain.
- Configure the client's Supabase project URL and publishable/anonymous client key through the build environment. A publishable client key is not an administrator credential; database and Storage access is enforced by the policies in this migration.
- Never put a `service_role` key, database password, or database connection string in browser code, committed files, Cloudflare Pages client environment variables, or screenshots.
- The site uses Supabase identities directly. It does not depend on ChatGPT login, SIWC, Cloudflare D1, or R2.

## Data contract

`public.businesses` columns: `id uuid`, `owner_id uuid`, `name text`, `slug text unique`, `published boolean`, `settings_json jsonb`, `products_json jsonb`, `draft_json jsonb`, `created_at timestamptz`, `updated_at timestamptz`.

Authenticated users can select only rows whose `owner_id = auth.uid()`. Anonymous users cannot read the table. Neither client role has direct insert, update, or delete permissions on the table. The RPCs derive the owner from `auth.uid()` and never accept an owner identifier from the client.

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

Every account can create up to ten businesses. Each starts published with an empty catalogue and an empty WhatsApp field. Renaming a business updates its name and leaves its shareable slug stable. The initial API has no whole-business delete or publish/unpublish RPC; those can be added in a later migration rather than by granting direct table writes.

Settings are reduced to these public fields: `name`, `tagline`, `description`, `logo`, `cover`, `primaryColor`, `accentColor`, `catalogTitle`, `about`, `whatsapp`, `email`, `website`, `address`, `hours`, and `socials.{instagram,facebook,tiktok,youtube}`. Optional fields use empty strings. Colours must be six-digit hex values. Social links require HTTPS and the corresponding platform's domain or subdomain. Website links use HTTP or HTTPS without embedded credentials.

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

Signed-in owners can read all their business files. Anonymous visitors can obtain signed image URLs only when a published business currently references the object in `settings.logo`, `settings.cover`, or the photos of a visible product. Draft-only and hidden-product files have no anonymous read access. Use:

```js
supabase.storage.from('catalog-media').createSignedUrls(objectPaths, 60);
```

Persist the `storage:...` references, never signed URLs. Refresh signed URLs when they expire. Supabase checks access when issuing a signed URL; a URL already issued remains usable until its 60-second expiry even if the publication is subsequently hidden. Hiding prevents new anonymous signatures. Deleting the object invalidates its existing URLs.

Restrictive Storage guards protect this bucket even if a broader permissive policy exists for another bucket. The migration leaves other buckets' policy behaviour unchanged. It does not inspect image bytes inside SQL: MIME and size restrictions are enforced by Supabase Storage, and the client must upload raster images with the matching type.

## Verification before publishing

Run the migration and the dedicated authorization tests against a development Supabase project. Test at least two real authenticated accounts and an anonymous client: cross-owner table reads, RPC writes, image references and uploads must fail; visible public catalogues and their images must work; drafts, hidden products and unpublished businesses must stay inaccessible anonymously. Also test validation failures without partial writes and file/business quota boundaries. The SQL source alone does not establish that a remote migration has been applied or that these live checks passed.

Reference behaviour: [database functions](https://supabase.com/docs/guides/database/functions), [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security), [Storage access control](https://supabase.com/docs/guides/storage/security/access-control), [bucket restrictions](https://supabase.com/docs/guides/storage/buckets/creating-buckets), and [signed URLs](https://supabase.com/docs/guides/storage/serving/downloads).

