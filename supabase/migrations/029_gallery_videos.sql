-- 029: Videos in the academy gallery (uploaded MP4/WebM/MOV files or YouTube links).
-- For a video row, image_url is the poster/thumbnail shown in the grid and video_url is what plays.

alter table public.gallery_photos
  add column if not exists media_type text not null default 'photo' check (media_type in ('photo','video')),
  add column if not exists video_url text,
  add column if not exists video_source text check (video_source in ('file','youtube')),
  add column if not exists poster_path text;

-- YouTube videos have no file in storage.
alter table public.gallery_photos alter column storage_path drop not null;

-- Allow video files in the gallery bucket (50 MB is the Supabase free-plan per-file maximum).
update storage.buckets set
  file_size_limit = 52428800,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime']
where id = 'academy-gallery';

notify pgrst, 'reload schema';
