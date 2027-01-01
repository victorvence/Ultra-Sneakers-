-- Administrative inbox cleanup, independent of offer, acceptance and customer history.
create table public.special_request_admin_archives (
 request_id uuid primary key references public.special_requests(id) on delete cascade,
 archived_at timestamptz not null default now(),
 archived_by uuid default auth.uid() references auth.users(id) on delete set null
);
create index special_request_admin_archived_at on public.special_request_admin_archives(archived_at desc);
alter table public.special_request_admin_archives enable row level security;
revoke all on public.special_request_admin_archives from public,anon,authenticated;
grant select,delete on public.special_request_admin_archives to authenticated;
grant insert(request_id) on public.special_request_admin_archives to authenticated;
create policy special_request_archive_staff_read on public.special_request_admin_archives for select to authenticated using ((select public.has_admin_access('special_requests',false)));
create policy special_request_archive_staff_insert on public.special_request_admin_archives for insert to authenticated with check ((select public.has_admin_access('special_requests',true)) and archived_by=(select auth.uid()));
create policy special_request_archive_staff_delete on public.special_request_admin_archives for delete to authenticated using ((select public.has_admin_access('special_requests',true)));

create function public.admin_list_special_requests(p_archived boolean default false,p_offset integer default 0,p_request_id uuid default null)
returns setof public.special_requests language plpgsql stable security invoker set search_path='' as $$
begin
 if not public.has_admin_access('special_requests',false) then raise exception 'Administrator access required' using errcode='42501'; end if;
 if p_archived is null or p_offset is null or p_offset<0 then raise exception 'Invalid request filter';end if;
 return query select r.* from public.special_requests r left join public.special_request_admin_archives a on a.request_id=r.id
 where ((p_request_id is not null and r.id=p_request_id) or (p_request_id is null and (a.request_id is not null)=p_archived))
 order by r.created_at desc,r.id limit 200 offset p_offset;
end;$$;
revoke all on function public.admin_list_special_requests(boolean,integer,uuid) from public,anon,authenticated;
grant execute on function public.admin_list_special_requests(boolean,integer,uuid) to authenticated;

create function public.admin_archive_special_request(p_request_id uuid,p_archive boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if not public.has_admin_access('special_requests',true) then raise exception 'Manage special requests permission required' using errcode='42501'; end if;
 if p_request_id is null or p_archive is null or not exists(select 1 from public.special_requests r where r.id=p_request_id) then raise exception 'Request not found';end if;
 if p_archive then insert into public.special_request_admin_archives(request_id) values(p_request_id) on conflict(request_id) do nothing;
 else delete from public.special_request_admin_archives where request_id=p_request_id;end if;
 return p_archive;
end;$$;
revoke all on function public.admin_archive_special_request(uuid,boolean) from public,anon,authenticated;
grant execute on function public.admin_archive_special_request(uuid,boolean) to authenticated;
