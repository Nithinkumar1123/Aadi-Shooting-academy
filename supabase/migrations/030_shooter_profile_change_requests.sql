-- Shooter profile changes require academy-admin approval.
create table if not exists public.shooter_profile_change_requests (
  id uuid primary key default gen_random_uuid(),
  shooter_id uuid not null references public.shooters(id) on delete cascade,
  requested_by uuid not null references auth.users(id),
  current_full_name text not null,
  requested_full_name text not null,
  current_discipline text,
  requested_discipline text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  review_note text
);
create index if not exists shooter_profile_change_pending_idx on public.shooter_profile_change_requests(status, requested_at desc);
create index if not exists shooter_profile_change_shooter_idx on public.shooter_profile_change_requests(shooter_id, requested_at desc);
alter table public.shooter_profile_change_requests enable row level security;
drop policy if exists "Admins read shooter profile change requests" on public.shooter_profile_change_requests;
create policy "Admins read shooter profile change requests" on public.shooter_profile_change_requests for select to authenticated using (public.is_academy_admin());
drop policy if exists "Shooters read own profile change requests" on public.shooter_profile_change_requests;
create policy "Shooters read own profile change requests" on public.shooter_profile_change_requests for select to authenticated using (requested_by = auth.uid());

create or replace function public.request_shooter_profile_change(
  p_shooter_id uuid, p_full_name text, p_discipline text
) returns uuid language plpgsql security definer set search_path = public
as $$
declare v_shooter public.shooters%rowtype; v_id uuid; v_name text := trim(coalesce(p_full_name,'')); v_discipline text := trim(coalesce(p_discipline,''));
begin
  if auth.uid() is null then raise exception 'Please sign in again'; end if;
  select * into v_shooter from public.shooters where id=p_shooter_id and user_id=auth.uid() and status='active' and approval_status='approved' for update;
  if not found then raise exception 'This shooter profile is not linked to your account'; end if;
  if length(v_name)<2 then raise exception 'Please enter a valid full name'; end if;
  if v_discipline not in ('10m Air Rifle','10m Air Pistol','50m Rifle','Other') then raise exception 'Please select a valid discipline'; end if;
  if v_name=v_shooter.full_name and v_discipline=coalesce(v_shooter.discipline,'') then raise exception 'No profile changes to submit'; end if;
  if exists(select 1 from public.shooter_profile_change_requests where shooter_id=p_shooter_id and status='pending') then raise exception 'You already have a profile change request waiting for admin review'; end if;
  insert into public.shooter_profile_change_requests(shooter_id,requested_by,current_full_name,requested_full_name,current_discipline,requested_discipline)
  values(p_shooter_id,auth.uid(),v_shooter.full_name,v_name,v_shooter.discipline,v_discipline) returning id into v_id;
  insert into public.notifications(audience,shooter_id,type,title,message,data)
  values('admin',p_shooter_id,'profile_change_request','Shooter profile change request',v_shooter.full_name||' requested a profile update.',jsonb_build_object('request_id',v_id,'shooter_id',p_shooter_id));
  return v_id;
end; $$;
revoke all on function public.request_shooter_profile_change(uuid,text,text) from public, anon;
grant execute on function public.request_shooter_profile_change(uuid,text,text) to authenticated;

create or replace function public.review_shooter_profile_change(p_request_id uuid,p_approve boolean,p_note text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare v_req public.shooter_profile_change_requests%rowtype;
begin
  if not public.is_academy_admin() then raise exception 'Not authorized'; end if;
  select * into v_req from public.shooter_profile_change_requests where id=p_request_id for update;
  if not found then raise exception 'Profile change request not found'; end if;
  if v_req.status <> 'pending' then raise exception 'This request has already been reviewed'; end if;
  update public.shooter_profile_change_requests set status=case when p_approve then 'approved' else 'rejected' end, reviewed_at=now(), reviewed_by=auth.uid(), review_note=nullif(trim(p_note),'') where id=p_request_id;
  if p_approve then
    update public.shooters set full_name=v_req.requested_full_name, discipline=v_req.requested_discipline, updated_at=now() where id=v_req.shooter_id;
  end if;
  insert into public.notifications(audience,shooter_id,type,title,message,data)
  values('shooter',v_req.shooter_id,case when p_approve then 'profile_change_approved' else 'profile_change_rejected' end,
    case when p_approve then 'Profile updated' else 'Profile change not approved' end,
    case when p_approve then 'Your requested profile changes have been approved.' else coalesce(nullif(trim(p_note),''),'Your profile change request was not approved. Please contact the academy.') end,
    jsonb_build_object('request_id',p_request_id));
end; $$;
revoke all on function public.review_shooter_profile_change(uuid,boolean,text) from public, anon;
grant execute on function public.review_shooter_profile_change(uuid,boolean,text) to authenticated;
