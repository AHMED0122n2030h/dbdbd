-- ============================================================
-- GUIGUI — إعداد قاعدة البيانات الكامل (شغّله مرة واحدة في Supabase → SQL Editor)
-- يُنشئ: الجداول، الفهارس، RLS، الدوال، Storage buckets، Realtime.
-- آمن للتشغيل عدة مرات (idempotent).
-- ============================================================

-- ============ 1) الجداول ============

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'مستخدم',
  bio text default '',
  avatar_url text,
  is_online boolean default false,
  last_seen timestamptz default now(),
  created_at timestamptz default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text default '',
  image_url text,
  shared_from uuid references public.posts(id) on delete set null,
  is_hidden boolean default false,
  created_at timestamptz default now()
);
create index if not exists posts_created_idx on public.posts(created_at desc);

create table if not exists public.likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (post_id, user_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  is_hidden boolean default false,
  created_at timestamptz default now()
);
create index if not exists comments_post_idx on public.comments(post_id, created_at);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  receiver_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  created_at timestamptz default now()
);
create index if not exists messages_pair_idx on public.messages(sender_id, receiver_id, created_at);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz default now(),
  primary key (group_id, user_id)
);

create table if not exists public.group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  created_at timestamptz default now()
);
create index if not exists gmsg_group_idx on public.group_messages(group_id, created_at);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  type text not null,
  message text not null,
  post_id uuid references public.posts(id) on delete set null,
  is_read boolean default false,
  created_at timestamptz default now()
);
create index if not exists notif_user_idx on public.notifications(user_id, created_at desc);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null,
  target_id uuid not null,
  reason text not null,
  status text default 'pending',
  created_at timestamptz default now()
);

-- ============ 2) الأدوار (منفصل عن profiles لتفادي رفع الصلاحيات) ============

do $$ begin
  create type public.app_role as enum ('admin', 'moderator', 'user');
exception when duplicate_object then null; end $$;

create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz default now(),
  unique (user_id, role)
);

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

-- ============ 3) صلاحيات Data API ============

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on public.profiles to authenticated;
grant select on public.profiles to anon;
grant select, insert, update, delete on public.posts to authenticated;
grant select on public.posts to anon;
grant select, insert, delete on public.likes to authenticated;
grant select on public.likes to anon;
grant select, insert, update, delete on public.comments to authenticated;
grant select on public.comments to anon;
grant select, insert, delete on public.messages to authenticated;
grant select, insert, delete on public.groups to authenticated;
grant select, insert, delete on public.group_members to authenticated;
grant select, insert, delete on public.group_messages to authenticated;
grant select, insert, update, delete on public.notifications to authenticated;
grant select, insert, update, delete on public.reports to authenticated;
grant select on public.user_roles to authenticated;

grant all on all tables in schema public to service_role;

-- ============ 4) إنشاء profile تلقائيًا عند التسجيل ============

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ 5) RPC: أول من يضغط يصبح الأدمن ============

create or replace function public.claim_first_admin()
returns text language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return 'not_logged_in'; end if;
  if exists (select 1 from public.user_roles where role = 'admin') then
    return 'already_exists';
  end if;
  insert into public.user_roles (user_id, role) values (v_uid, 'admin');
  return 'ok';
end $$;

grant execute on function public.claim_first_admin() to authenticated;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, anon;

-- ============ 6) RLS ============

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;
alter table public.messages enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_messages enable row level security;
alter table public.notifications enable row level security;
alter table public.reports enable row level security;
alter table public.user_roles enable row level security;

-- profiles: الكل يقرأ، صاحبه يعدل، الأدمن يعدل
drop policy if exists p_profiles_select on public.profiles;
create policy p_profiles_select on public.profiles for select using (true);
drop policy if exists p_profiles_update_self on public.profiles;
create policy p_profiles_update_self on public.profiles for update
  using (auth.uid() = id or public.has_role(auth.uid(),'admin'))
  with check (auth.uid() = id or public.has_role(auth.uid(),'admin'));
drop policy if exists p_profiles_insert_self on public.profiles;
create policy p_profiles_insert_self on public.profiles for insert
  with check (auth.uid() = id);

-- posts
drop policy if exists p_posts_select on public.posts;
create policy p_posts_select on public.posts for select using (true);
drop policy if exists p_posts_insert on public.posts;
create policy p_posts_insert on public.posts for insert with check (auth.uid() = user_id);
drop policy if exists p_posts_update on public.posts;
create policy p_posts_update on public.posts for update
  using (auth.uid() = user_id or public.has_role(auth.uid(),'admin'));
drop policy if exists p_posts_delete on public.posts;
create policy p_posts_delete on public.posts for delete
  using (auth.uid() = user_id or public.has_role(auth.uid(),'admin'));

-- likes
drop policy if exists p_likes_select on public.likes;
create policy p_likes_select on public.likes for select using (true);
drop policy if exists p_likes_insert on public.likes;
create policy p_likes_insert on public.likes for insert with check (auth.uid() = user_id);
drop policy if exists p_likes_delete on public.likes;
create policy p_likes_delete on public.likes for delete using (auth.uid() = user_id);

-- comments
drop policy if exists p_comments_select on public.comments;
create policy p_comments_select on public.comments for select using (true);
drop policy if exists p_comments_insert on public.comments;
create policy p_comments_insert on public.comments for insert with check (auth.uid() = user_id);
drop policy if exists p_comments_update on public.comments;
create policy p_comments_update on public.comments for update
  using (auth.uid() = user_id or public.has_role(auth.uid(),'admin'));
drop policy if exists p_comments_delete on public.comments;
create policy p_comments_delete on public.comments for delete
  using (auth.uid() = user_id or public.has_role(auth.uid(),'admin'));

-- messages
drop policy if exists p_msg_select on public.messages;
create policy p_msg_select on public.messages for select
  using (auth.uid() = sender_id or auth.uid() = receiver_id);
drop policy if exists p_msg_insert on public.messages;
create policy p_msg_insert on public.messages for insert
  with check (auth.uid() = sender_id);
drop policy if exists p_msg_delete on public.messages;
create policy p_msg_delete on public.messages for delete
  using (auth.uid() = sender_id or public.has_role(auth.uid(),'admin'));

-- groups: الكل يشوف، أي مستخدم يقدر ينشئ
drop policy if exists p_groups_select on public.groups;
create policy p_groups_select on public.groups for select using (true);
drop policy if exists p_groups_insert on public.groups;
create policy p_groups_insert on public.groups for insert with check (auth.uid() = created_by);
drop policy if exists p_groups_delete on public.groups;
create policy p_groups_delete on public.groups for delete
  using (auth.uid() = created_by or public.has_role(auth.uid(),'admin'));

-- group_members
drop policy if exists p_gm_select on public.group_members;
create policy p_gm_select on public.group_members for select using (true);
drop policy if exists p_gm_insert on public.group_members;
create policy p_gm_insert on public.group_members for insert with check (auth.uid() = user_id);
drop policy if exists p_gm_delete on public.group_members;
create policy p_gm_delete on public.group_members for delete using (auth.uid() = user_id);

-- group_messages: أعضاء المجموعة فقط
drop policy if exists p_gmsg_select on public.group_messages;
create policy p_gmsg_select on public.group_messages for select
  using (exists (select 1 from public.group_members where group_id = group_messages.group_id and user_id = auth.uid()));
drop policy if exists p_gmsg_insert on public.group_messages;
create policy p_gmsg_insert on public.group_messages for insert
  with check (auth.uid() = user_id
    and exists (select 1 from public.group_members where group_id = group_messages.group_id and user_id = auth.uid()));
drop policy if exists p_gmsg_delete on public.group_messages;
create policy p_gmsg_delete on public.group_messages for delete
  using (auth.uid() = user_id or public.has_role(auth.uid(),'admin'));

-- notifications: صاحبها يقرأها، أي مستخدم يقدر ينشئها لغيره (like/comment/message)
drop policy if exists p_notif_select on public.notifications;
create policy p_notif_select on public.notifications for select using (auth.uid() = user_id);
drop policy if exists p_notif_insert on public.notifications;
create policy p_notif_insert on public.notifications for insert
  with check (auth.uid() = actor_id or public.has_role(auth.uid(),'admin'));
drop policy if exists p_notif_update on public.notifications;
create policy p_notif_update on public.notifications for update using (auth.uid() = user_id);
drop policy if exists p_notif_delete on public.notifications;
create policy p_notif_delete on public.notifications for delete using (auth.uid() = user_id);

-- reports: أي مستخدم يبلّغ، الأدمن يشوف/يعدل
drop policy if exists p_reports_insert on public.reports;
create policy p_reports_insert on public.reports for insert with check (auth.uid() = reporter_id);
drop policy if exists p_reports_select on public.reports;
create policy p_reports_select on public.reports for select
  using (public.has_role(auth.uid(),'admin'));
drop policy if exists p_reports_update on public.reports;
create policy p_reports_update on public.reports for update
  using (public.has_role(auth.uid(),'admin'));

-- user_roles: المستخدم يقرأ أدواره فقط، الأدمن يديرها
drop policy if exists p_roles_select_self on public.user_roles;
create policy p_roles_select_self on public.user_roles for select
  using (auth.uid() = user_id or public.has_role(auth.uid(),'admin'));
drop policy if exists p_roles_admin_all on public.user_roles;
create policy p_roles_admin_all on public.user_roles for all
  using (public.has_role(auth.uid(),'admin'))
  with check (public.has_role(auth.uid(),'admin'));

-- ============ 7) Storage buckets ============

insert into storage.buckets (id, name, public) values ('post-images','post-images', true)
  on conflict (id) do update set public = true;
insert into storage.buckets (id, name, public) values ('avatars','avatars', true)
  on conflict (id) do update set public = true;

drop policy if exists p_storage_read on storage.objects;
create policy p_storage_read on storage.objects for select
  using (bucket_id in ('post-images','avatars'));

drop policy if exists p_storage_upload on storage.objects;
create policy p_storage_upload on storage.objects for insert
  with check (bucket_id in ('post-images','avatars')
    and auth.role() = 'authenticated'
    and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists p_storage_delete on storage.objects;
create policy p_storage_delete on storage.objects for delete
  using (bucket_id in ('post-images','avatars')
    and (storage.foldername(name))[1] = auth.uid()::text);

-- ============ 8) Realtime ============

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'posts') then
    alter publication supabase_realtime add table public.posts;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'likes') then
    alter publication supabase_realtime add table public.likes;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'comments') then
    alter publication supabase_realtime add table public.comments;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'group_messages') then
    alter publication supabase_realtime add table public.group_messages;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'groups') then
    alter publication supabase_realtime add table public.groups;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'group_members') then
    alter publication supabase_realtime add table public.group_members;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles') then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;

-- تم ✅
