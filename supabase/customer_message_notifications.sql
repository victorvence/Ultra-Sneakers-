-- Customer message notifications: staged migration; do not apply to production before review.
begin;
create table if not exists public.customer_message_notifications (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references auth.users(id) on delete cascade,
 message_id uuid not null unique references public.support_messages(id) on delete cascade,
 title text not null default 'Ultra Sneakers',
 preview text not null,
 read_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists customer_message_notifications_unread_idx
 on public.customer_message_notifications(customer_id,created_at desc) where read_at is null;
alter table public.customer_message_notifications enable row level security;
revoke all on public.customer_message_notifications from anon,authenticated;
grant select on public.customer_message_notifications to authenticated;
grant update(read_at) on public.customer_message_notifications to authenticated;
create policy customer_message_notifications_read on public.customer_message_notifications
 for select to authenticated using(customer_id=(select auth.uid()));
create policy customer_message_notifications_mark_read on public.customer_message_notifications
 for update to authenticated using(customer_id=(select auth.uid()))
 with check(customer_id=(select auth.uid()));
create or replace function public.support_notify_customer_reply()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
 if new.sender_id <> new.customer_id and exists (
   select 1 from public.admins a where a.user_id=new.sender_id
 ) then
   insert into public.customer_message_notifications(customer_id,message_id,preview)
   values(new.customer_id,new.id,left(coalesce(nullif(trim(new.body),''),'New attachment'),180))
   on conflict(message_id) do nothing;
 end if;
 return new;
end; $$;
drop trigger if exists support_notify_customer_reply_trigger on public.support_messages;
create trigger support_notify_customer_reply_trigger
after insert on public.support_messages for each row
execute function public.support_notify_customer_reply();
commit;
