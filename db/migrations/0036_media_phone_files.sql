-- =============================================================================
-- Phone files: a photo's smaller versions, for screens under 768 px
-- =============================================================================
-- An Admin upload is one file up to 2000 px wide, and a photo set's 1280 px
-- file (0020) is often 400 kB: too heavy for a phone. Each row here is a
-- narrower copy of a `media` row's photo, about 200 kB at most
-- (shared/phone-photos.ts says which widths). For a photo set they belong to
-- its 1280 px row.
--
-- Admin uploads add them as they go; `npm run images:phone-files` makes the
-- missing ones. A photo with none shows as it did before. Deleting the photo
-- from the library deletes these too.
--
-- Adds a table and changes nothing else. Idempotent, like the others.
-- =============================================================================

begin;

create table if not exists public.media_phone_files (
  media_id     uuid not null references public.media (id) on delete cascade,
  width        integer not null check (width between 1 and 1200),
  key          text not null unique check (key ~ '^phone/[0-9]+-[0-9a-f]+\.(jpg|webp)$'),
  url          text not null unique check (url like 'https://%'),
  content_type text not null check (content_type in ('image/jpeg', 'image/webp')),
  bytes        integer not null check (bytes between 1 and 1048576),
  created_at   timestamptz not null default now(),
  primary key (media_id, width)
);

comment on table public.media_phone_files is
  'Narrower copies of a media photo, offered to screens under 768 px (shared/phone-photos.ts).';

commit;
