begin;
create table if not exists public.support_threads (
 customer_id uuid primary key references auth.users(id) on delete cascade,
 blocked boolean not null default false,
 created_at timestamptz not null default now()
);
create table if not exists public.support_messages (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references public.support_threads(customer_id) on delete cascade,
 sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 body text not null default '' check (char_length(body)<=12000),
 attachment_path text,
 attachment_type text check (attachment_type in ('image','video','audio')),
 created_at timestamptz not null default now(),
 check (body<>'' or attachment_path is not null),
 check ((attachment_path is null and attachment_type is null) or (attachment_path is not null and attachment_type is not null and split_part(attachment_path,'/',1)=customer_id::text))
);
create index if not exists support_messages_thread_time on public.support_messages(customer_id,created_at);
create or replace function public.support_is_admin() returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.admins where user_id=auth.uid()) $$;
revoke all on function public.support_is_admin() from public;
grant execute on function public.support_is_admin() to authenticated;
alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
revoke all on public.support_threads,public.support_messages from anon,authenticated;
grant select,insert on public.support_threads,public.support_messages to authenticated;
grant update(blocked) on public.support_threads to authenticated;
create policy support_thread_read on public.support_threads for select to authenticated using(customer_id=auth.uid() or public.support_is_admin());
create policy support_thread_create on public.support_threads for insert to authenticated with check(customer_id=auth.uid() and not blocked);
create policy support_thread_block on public.support_threads for update to authenticated using(public.support_is_admin()) with check(public.support_is_admin());
create policy support_message_read on public.support_messages for select to authenticated using(customer_id=auth.uid() or public.support_is_admin());
create policy support_message_send on public.support_messages for insert to authenticated with check(sender_id=auth.uid() and (public.support_is_admin() or (customer_id=auth.uid() and exists(select 1 from public.support_threads t where t.customer_id=support_messages.customer_id and not t.blocked))));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('support-private','support-private',false,52428800,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime','audio/mpeg','audio/mp4','audio/webm','audio/wav','audio/ogg']) on conflict(id) do nothing;
create policy support_media_read on storage.objects for select to authenticated using(bucket_id='support-private' and (split_part(name,'/',1)=auth.uid()::text or public.support_is_admin()));
create policy support_media_upload on storage.objects for insert to authenticated with check(bucket_id='support-private' and (public.support_is_admin() or (split_part(name,'/',1)=auth.uid()::text and exists(select 1 from public.support_threads t where t.customer_id=auth.uid() and not t.blocked))));
commit;