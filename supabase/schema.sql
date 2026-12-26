-- STARKAR Supabase Postgres Schema (Data & URLs ONLY — NEVER store files in Supabase Storage)
-- Run this once in your Supabase Project -> SQL Editor.

create table if not exists public.app_documents (
  collection text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  owner_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);

create index if not exists idx_app_documents_collection_created
  on public.app_documents (collection, created_at desc);

create index if not exists idx_app_documents_collection_updated
  on public.app_documents (collection, updated_at desc);

create index if not exists idx_app_documents_owner
  on public.app_documents (owner_id);

create index if not exists idx_app_documents_data_gin
  on public.app_documents using gin (data);

-- Auto-update updated_at on every row change
create or replace function public.set_app_documents_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_app_documents_updated_at on public.app_documents;
create trigger trg_app_documents_updated_at
  before update on public.app_documents
  for each row execute function public.set_app_documents_updated_at();

-- Enable Realtime broadcasts for instant feed, chat, likes, notifications & audio updates
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'app_documents'
  ) then
    alter publication supabase_realtime add table public.app_documents;
  end if;
end;
$$;

-- Helper: check if current JWT email is an admin
create or replace function public.is_starkar_admin()
returns boolean
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in (
    'mdsalikanwar2001@gmail.com',
    'aakif70700@gmail.com'
  );
$$;

-- Row Level Security (strict, zero anonymous writes)
alter table public.app_documents enable row level security;

drop policy if exists "Public read for public collections" on public.app_documents;
create policy "Public read for public collections"
  on public.app_documents
  for select
  using (
    collection in (
      'profiles',
      'users',
      'posts',
      'reels',
      'stories',
      'audio_tracks',
      'chat_themes',
      'subscription_plans',
      'app_settings',
      'follows'
    )
    or collection like 'posts/%'
    or collection like 'reels/%'
    or collection like 'stories/%'
    or (auth.role() = 'authenticated')
  );

drop policy if exists "Authenticated insert own or admin" on public.app_documents;
create policy "Authenticated insert own or admin"
  on public.app_documents
  for insert
  with check (
    auth.role() = 'authenticated'
    and (
      public.is_starkar_admin()
      or owner_id is null
      or owner_id = auth.uid()::text
      or collection like 'posts/%'
      or collection like 'reels/%'
      or collection like 'stories/%'
      or collection like 'conversations%'
      or collection like 'notifications%'
      or collection in ('follows', 'reports', 'transactions', 'monetization_requests', 'golden_star_applications')
    )
  );

drop policy if exists "Authenticated update own or admin" on public.app_documents;
create policy "Authenticated update own or admin"
  on public.app_documents
  for update
  using (
    auth.role() = 'authenticated'
    and (
      public.is_starkar_admin()
      or owner_id is null
      or owner_id = auth.uid()::text
      or collection in ('posts', 'reels', 'stories', 'profiles', 'users', 'follows', 'conversations', 'notifications')
      or collection like 'posts/%'
      or collection like 'reels/%'
      or collection like 'stories/%'
      or collection like 'conversations/%'
    )
  )
  with check (
    auth.role() = 'authenticated'
  );

drop policy if exists "Authenticated delete own or admin" on public.app_documents;
create policy "Authenticated delete own or admin"
  on public.app_documents
  for delete
  using (
    auth.role() = 'authenticated'
    and (
      public.is_starkar_admin()
      or owner_id = auth.uid()::text
      or collection like 'posts/%'
      or collection like 'reels/%'
      or collection like 'stories/%'
      or collection in ('follows', 'notifications')
    )
  );

-- Convenient read views so URLs and metadata are easy to inspect in Supabase Table Editor
create or replace view public.audio_tracks_view as
select
  id,
  data ->> 'title' as title,
  data ->> 'artist' as artist,
  data ->> 'duration' as duration,
  data ->> 'category' as category,
  data ->> 'audioUrl' as "audioUrl",
  coalesce((data ->> 'isActive')::boolean, true) as "isActive",
  created_at,
  updated_at
from public.app_documents
where collection = 'audio_tracks';

create or replace view public.reels_view as
select
  id,
  data ->> 'authorId' as "authorId",
  data ->> 'caption' as caption,
  data ->> 'mediaUrl' as "videoUrl",
  data ->> 'coverUrl' as "coverUrl",
  data ->> 'audioTrack' as "audioTrack",
  data ->> 'audioUrl' as "audioUrl",
  coalesce((data ->> 'likesCount')::int, 0) as "likesCount",
  coalesce((data ->> 'commentsCount')::int, 0) as "commentsCount",
  data ->> 'status' as status,
  created_at,
  updated_at
from public.app_documents
where collection = 'reels';

create or replace view public.posts_view as
select
  id,
  data ->> 'authorId' as "authorId",
  data ->> 'caption' as caption,
  data -> 'mediaUrls' as "mediaUrls",
  coalesce((data ->> 'likesCount')::int, 0) as "likesCount",
  coalesce((data ->> 'commentsCount')::int, 0) as "commentsCount",
  created_at,
  updated_at
from public.app_documents
where collection = 'posts';

create or replace view public.profiles_view as
select
  id,
  data ->> 'username' as username,
  data ->> 'displayName' as "displayName",
  data ->> 'avatarUrl' as "avatarUrl",
  coalesce((data ->> 'followersCount')::int, 0) as "followersCount",
  coalesce((data ->> 'followingCount')::int, 0) as "followingCount",
  created_at,
  updated_at
from public.app_documents
where collection = 'profiles';
