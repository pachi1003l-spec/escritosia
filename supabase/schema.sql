-- =============================================================================
-- ESCRITOSIA — Esquema SQL para Supabase (PostgreSQL + RLS + Realtime)
-- Pega y ejecuta este script completo en el SQL Editor de tu proyecto Supabase.
-- =============================================================================

-- 1. PERFILES DE AUTORES (enlazado a auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  author_name text not null,
  role text not null default 'user' check (role in ('user', 'moderator', 'admin')),
  is_founder boolean not null default false,
  age_bracket text not null default 'adult' check (age_bracket in ('adult', 'teen-16-17', 'minor-13-15', 'under-13')),
  is_minor boolean not null default false,
  bio text not null default '',
  privacy_settings jsonb not null default '{
    "profileVisibility": "community",
    "defaultPostVisibility": "private",
    "allowCommentsFrom": "everyone",
    "allowCollaboratorInvites": true,
    "showStatsPublicly": true
  }'::jsonb,
  notification_preferences jsonb not null default '{
    "likes": true,
    "comments": true,
    "newFollowers": true,
    "collabInvites": true,
    "workActivity": true,
    "platformUpdates": true,
    "channels": {"inApp": true, "email": true, "push": false}
  }'::jsonb,
  accepted_policies jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Lectura pública de perfiles comunitarios" on public.profiles;
create policy "Lectura pública de perfiles comunitarios"
  on public.profiles
  for select
  using (true);

drop policy if exists "El usuario inserta su propio perfil" on public.profiles;
create policy "El usuario inserta su propio perfil"
  on public.profiles
  for insert
  with check (auth.uid() = id);

drop policy if exists "El usuario actualiza su propio perfil" on public.profiles;
create policy "El usuario actualiza su propio perfil"
  on public.profiles
  for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Trigger automático para crear el perfil apenas se registra el usuario en Supabase Auth
create or replace function public.handle_new_escritosia_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_age_bracket text;
  v_is_minor boolean;
  v_author_name text;
begin
  v_age_bracket := coalesce(new.raw_user_meta_data ->> 'age_bracket', 'adult');
  if v_age_bracket not in ('adult', 'teen-16-17', 'minor-13-15', 'under-13') then
    v_age_bracket := 'adult';
  end if;
  v_is_minor := v_age_bracket <> 'adult';
  v_author_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'author_name'), ''),
    split_part(coalesce(new.email, 'autor'), '@', 1)
  );

  insert into public.profiles (
    id, email, author_name, age_bracket, is_minor
  )
  values (
    new.id,
    lower(coalesce(new.email, '')),
    v_author_name,
    v_age_bracket,
    v_is_minor
  )
  on conflict (id) do update set
    email = excluded.email,
    author_name = coalesce(nullif(excluded.author_name, ''), public.profiles.author_name),
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_escritosia on auth.users;
create trigger on_auth_user_created_escritosia
  after insert on auth.users
  for each row execute procedure public.handle_new_escritosia_user();

-- 2. ESCRITOS PRIVADOS DEL AUTOR (sincronización privada entre dispositivos)
-- Estrictamente aislados por RLS: nadie más puede leer ni editar borradores privados.
create table if not exists public.escritos (
  id text primary key,
  owner_user_id uuid not null references auth.users (id) on delete cascade,
  folder_id text,
  title text not null default 'Sin título',
  content text not null default '',
  literary_category text not null default 'Escrito',
  visibility text not null default 'private',
  publish_destination text not null default 'none',
  age_rating text not null default 'ATP',
  collaborators jsonb not null default '[]'::jsonb,
  archived boolean not null default false,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_escritos_owner on public.escritos (owner_user_id, updated_at desc);

alter table public.escritos enable row level security;

drop policy if exists "Solo el autor lee sus propios borradores" on public.escritos;
create policy "Solo el autor lee sus propios borradores"
  on public.escritos
  for select
  using (auth.uid() = owner_user_id);

drop policy if exists "Solo el autor crea sus propios borradores" on public.escritos;
create policy "Solo el autor crea sus propios borradores"
  on public.escritos
  for insert
  with check (auth.uid() = owner_user_id);

drop policy if exists "Solo el autor actualiza sus propios borradores" on public.escritos;
create policy "Solo el autor actualiza sus propios borradores"
  on public.escritos
  for update
  using (auth.uid() = owner_user_id)
  with check (auth.uid() = owner_user_id);

drop policy if exists "Solo el autor elimina sus propios borradores" on public.escritos;
create policy "Solo el autor elimina sus propios borradores"
  on public.escritos
  for delete
  using (auth.uid() = owner_user_id);

-- 3. PUBLICACIONES COMPARTIDAS (Muro, El Rincón y Explorar / Lecturas Públicas)
create table if not exists public.escritosia_public_posts (
  id text primary key,
  doc_id text not null,
  author_user_id uuid not null references auth.users (id) on delete cascade,
  author_name text not null,
  title text not null,
  excerpt text not null default '',
  content text not null default '',
  cover_image_url text,
  destination text not null default 'muro' check (destination in ('muro', 'rincon')),
  literary_category text not null default 'Escrito',
  visibility text not null default 'public' check (visibility in ('public', 'followers')),
  comment_policy text not null default 'everyone' check (comment_policy in ('everyone', 'followers', 'none')),
  age_rating text not null default 'ATP' check (age_rating in ('ATP', '13+', '16+', '18+')),
  content_warnings jsonb not null default '[]'::jsonb,
  collaborators jsonb not null default '[]'::jsonb,
  archived boolean not null default false,
  moderation_status text not null default 'ok',
  likes_count integer not null default 0,
  saves_count integer not null default 0,
  views_count integer not null default 0,
  comments_count integer not null default 0,
  payload jsonb not null,
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_public_posts_feed
  on public.escritosia_public_posts (archived, visibility, destination, published_at desc);

alter table public.escritosia_public_posts enable row level security;

drop policy if exists "Lectura pública de escritos publicados" on public.escritosia_public_posts;
create policy "Lectura pública de escritos publicados"
  on public.escritosia_public_posts
  for select
  using (
    (not archived and visibility = 'public' and moderation_status = 'ok')
    or (not archived and visibility = 'followers' and auth.uid() is not null and moderation_status = 'ok')
    or (auth.uid() = author_user_id)
  );

drop policy if exists "Autor autenticado publica sus escritos" on public.escritosia_public_posts;
create policy "Autor autenticado publica sus escritos"
  on public.escritosia_public_posts
  for insert
  with check (auth.uid() = author_user_id);

drop policy if exists "Autor autenticado actualiza sus escritos publicados" on public.escritosia_public_posts;
create policy "Autor autenticado actualiza sus escritos publicados"
  on public.escritosia_public_posts
  for update
  using (auth.uid() = author_user_id)
  with check (auth.uid() = author_user_id);

drop policy if exists "Autor autenticado retira sus escritos publicados" on public.escritosia_public_posts;
create policy "Autor autenticado retira sus escritos publicados"
  on public.escritosia_public_posts
  for delete
  using (auth.uid() = author_user_id);

-- 4. COMENTARIOS EN PUBLICACIONES
create table if not exists public.escritosia_public_comments (
  id text primary key,
  post_id text not null references public.escritosia_public_posts (id) on delete cascade,
  author_user_id text not null,
  author_name text not null,
  content text not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_public_comments_post
  on public.escritosia_public_comments (post_id, created_at asc);

alter table public.escritosia_public_comments enable row level security;

drop policy if exists "Lectura pública de comentarios" on public.escritosia_public_comments;
create policy "Lectura pública de comentarios"
  on public.escritosia_public_comments
  for select
  using (true);

drop policy if exists "Lectores y autores pueden comentar" on public.escritosia_public_comments;
create policy "Lectores y autores pueden comentar"
  on public.escritosia_public_comments
  for insert
  with check (char_length(trim(content)) > 0);

-- 5. CARPETAS / COLECCIONES PÚBLICAS
create table if not exists public.escritosia_public_folders (
  id text primary key,
  owner_user_id uuid not null references auth.users (id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.escritosia_public_folders enable row level security;

drop policy if exists "Lectura pública de carpetas compartidas" on public.escritosia_public_folders;
create policy "Lectura pública de carpetas compartidas"
  on public.escritosia_public_folders
  for select
  using (true);

drop policy if exists "Dueño gestiona sus carpetas públicas" on public.escritosia_public_folders;
create policy "Dueño gestiona sus carpetas públicas"
  on public.escritosia_public_folders
  for all
  using (auth.uid() = owner_user_id)
  with check (auth.uid() = owner_user_id);

-- 6. BIBLIOTECA PÚBLICA DE IMÁGENES
create table if not exists public.escritosia_public_library (
  id text primary key,
  owner_user_id uuid not null references auth.users (id) on delete cascade,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.escritosia_public_library enable row level security;

drop policy if exists "Lectura pública de biblioteca compartida" on public.escritosia_public_library;
create policy "Lectura pública de biblioteca compartida"
  on public.escritosia_public_library
  for select
  using (true);

drop policy if exists "Dueño gestiona sus imágenes públicas" on public.escritosia_public_library;
create policy "Dueño gestiona sus imágenes públicas"
  on public.escritosia_public_library
  for all
  using (auth.uid() = owner_user_id)
  with check (auth.uid() = owner_user_id);

-- 7. FUNCIÓN ATÓMICA PARA CONTADORES PÚBLICOS (Me gusta, Guardados, Vistas, Comentarios)
create or replace function public.escritosia_update_post_metric(
  p_post_id text,
  p_metric text,
  p_delta integer default 1
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_metric = 'likes' then
    update public.escritosia_public_posts
    set likes_count = greatest(0, likes_count + p_delta),
        payload = jsonb_set(payload, '{likesCount}', to_jsonb(greatest(0, likes_count + p_delta)))
    where id = p_post_id;
  elsif p_metric = 'saves' then
    update public.escritosia_public_posts
    set saves_count = greatest(0, saves_count + p_delta),
        payload = jsonb_set(payload, '{savesCount}', to_jsonb(greatest(0, saves_count + p_delta)))
    where id = p_post_id;
  elsif p_metric = 'views' then
    update public.escritosia_public_posts
    set views_count = greatest(0, views_count + p_delta),
        payload = jsonb_set(payload, '{viewsCount}', to_jsonb(greatest(0, views_count + p_delta)))
    where id = p_post_id;
  elsif p_metric = 'comments' then
    update public.escritosia_public_posts
    set comments_count = greatest(0, comments_count + p_delta),
        payload = jsonb_set(payload, '{commentsCount}', to_jsonb(greatest(0, comments_count + p_delta)))
    where id = p_post_id;
  end if;
end;
$$;

grant execute on function public.escritosia_update_post_metric(text, text, integer) to anon, authenticated;

-- 8. REALTIME EN TIEMPO REAL PARA PUBLICACIONES Y COMENTARIOS
alter publication supabase_realtime add table public.escritosia_public_posts;
alter publication supabase_realtime add table public.escritosia_public_comments;
