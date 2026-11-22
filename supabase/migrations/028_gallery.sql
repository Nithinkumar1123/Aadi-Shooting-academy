-- 028: Academy photo gallery.
-- Admins / reception upload photos of the academy (range, training, events, achievements).
-- Published photos are visible to EVERYONE (including visitors who are not signed in) on the public
-- home page, so prospective members can see the academy before they join.

create table if not exists public.gallery_photos (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  image_url text not null,
  title text,
  category text not null default 'training'
    check (category in ('training','facility','events','achievements','community')),
  width int,
  height int,
  is_published boolean not null default true,
  is_featured boolean not null default false,
  sort_order int not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists gallery_photos_order_idx
  on public.gallery_photos (is_published, is_featured desc, sort_order, created_at desc);

alter table public.gallery_photos enable row level security;

drop policy if exists "Gallery public read" on public.gallery_photos;
drop policy if exists "Gallery admin read all" on public.gallery_photos;
drop policy if exists "Gallery admin insert" on public.gallery_photos;
drop policy if exists "Gallery admin update" on public.gallery_photos;
drop policy if exists "Gallery admin delete" on public.gallery_photos;

-- Anyone (visitors included) can read PUBLISHED photos.
create policy "Gallery public read" on public.gallery_photos
  for select to anon, authenticated using (is_published);
-- Staff can also see hidden photos.
create policy "Gallery admin read all" on public.gallery_photos
  for select to authenticated using (public.is_academy_admin());
create policy "Gallery admin insert" on public.gallery_photos
  for insert to authenticated with check (public.is_academy_admin());
create policy "Gallery admin update" on public.gallery_photos
  for update to authenticated using (public.is_academy_admin()) with check (public.is_academy_admin());
create policy "Gallery admin delete" on public.gallery_photos
  for delete to authenticated using (public.is_academy_admin());

grant select on public.gallery_photos to anon, authenticated;
grant insert, update, delete on public.gallery_photos to authenticated;

-- Public storage bucket for the image files themselves.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('academy-gallery', 'academy-gallery', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Gallery files public read" on storage.objects;
drop policy if exists "Gallery files admin insert" on storage.objects;
drop policy if exists "Gallery files admin update" on storage.objects;
drop policy if exists "Gallery files admin delete" on storage.objects;

create policy "Gallery files public read" on storage.objects
  for select to public using (bucket_id = 'academy-gallery');
create policy "Gallery files admin insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'academy-gallery' and public.is_academy_admin());
create policy "Gallery files admin update" on storage.objects
  for update to authenticated using (bucket_id = 'academy-gallery' and public.is_academy_admin())
  with check (bucket_id = 'academy-gallery' and public.is_academy_admin());
create policy "Gallery files admin delete" on storage.objects
  for delete to authenticated using (bucket_id = 'academy-gallery' and public.is_academy_admin());

notify pgrst, 'reload schema';
