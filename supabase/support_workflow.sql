-- Ultra Sneakers: human handoff and prioritized support queue.
-- Apply only after supabase/support_chat.sql; review in staging first.
begin;
alter table public.support_threads
  add column if not exists assistant_enabled boolean not null default true,
  add column if not exists status text not null default 'new',
  add column if not exists priority text not null default 'normal',
  add column if not exists waiting_since timestamptz,
  add column if not exists handoff_reason text,
  add column if not exists updated_at timestamptz not null default now();
alter table public.support_threads
  drop constraint if exists support_threads_status_check;
alter table public.support_threads
  add constraint support_threads_status_check
  check (status in ('new','waiting','human','resolved'));
alter table public.support_threads
  drop constraint if exists support_threads_priority_check;
alter table public.support_threads
  add constraint support_threads_priority_check
  check (priority in ('normal','urgent'));
-- Customers can request a human, but cannot turn the bot back on or set priority.
create or replace function public.support_request_human(p_reason text default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.support_threads
  set assistant_enabled=false, status='waiting', waiting_since=now(),
      handoff_reason=left(nullif(trim(p_reason),''),500), updated_at=now()
  where customer_id=auth.uid() and not blocked;
  if not found then raise exception 'Support thread not found'; end if;
end; $$;
revoke all on function public.support_request_human(text) from public;
grant execute on function public.support_request_human(text) to authenticated;
-- Human agent controls priority, status, and when the assistant resumes.
create or replace function public.support_admin_update_thread(
 p_customer_id uuid, p_status text default null, p_priority text default null,
 p_assistant_enabled boolean default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
 if not public.support_is_admin() then raise exception 'Admin required'; end if;
 if p_status is not null and p_status not in ('new','waiting','human','resolved')
 then raise exception 'Invalid status'; end if;
 if p_priority is not null and p_priority not in ('normal','urgent')
 then raise exception 'Invalid priority'; end if;
 update public.support_threads
 set status=coalesce(p_status,status),
     priority=coalesce(p_priority,priority),
     assistant_enabled=coalesce(p_assistant_enabled,assistant_enabled),
     waiting_since=case when p_status='waiting' and status<>'waiting' then now()
                        when p_status='resolved' then null else waiting_since end,
     updated_at=now()
 where customer_id=p_customer_id;
 if not found then raise exception 'Support thread not found'; end if;
end; $$;
revoke all on function public.support_admin_update_thread(uuid,text,text,boolean) from public;
grant execute on function public.support_admin_update_thread(uuid,text,text,boolean) to authenticated;
create index if not exists support_threads_queue_idx
on public.support_threads(priority,status,waiting_since);
commit;
