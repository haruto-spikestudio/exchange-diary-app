alter table public.diaries add column current_order_version bigint not null default 0;
alter table public.diaries add column next_order_version bigint not null default 0;
alter table public.diaries add column next_order uuid[] not null default '{}';
alter table public.diary_members add column exit_cleaned boolean not null default false;
update public.diaries d set next_order = coalesce((select array_agg(m.user_id order by m.joined_at, m.user_id)
  from public.diary_members m where m.diary_id = d.id and m.left_at is null), '{}'::uuid[]);
alter table public.invites drop constraint invites_revocation_reason_check;
alter table public.invites add constraint invites_revocation_reason_check check (revocation_reason in ('manual','full','departed'));

-- The deletion-consent flow is not exposed until it is implemented. Exit can
-- cancel any pending proposal atomically with cleanup.
create table private.deletion_proposals (
  diary_id uuid primary key references public.diaries on delete cascade,
  proposed_by uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
revoke all on private.deletion_proposals from public, anon, authenticated;

-- Recheck the member row after waiting for the diary lock. FOR UPDATE applies
-- PostgreSQL's concurrent-update recheck even when the caller began earlier.
create function private.lock_active_member(p_diary uuid,p_user uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.diary_members where diary_id=p_diary and user_id=p_user and left_at is null for update;
  return found and not exists(select 1 from public.blocks where diary_id=p_diary and blocked_id=p_user);
end;
$$;
revoke all on function private.lock_active_member(uuid,uuid) from public, anon, authenticated;

-- An insertion authorized before an exit must not commit after cleanup.
-- Check before locking too, so an unauthorized caller cannot hold a diary lock.
create function private.lock_active_member_write() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return new; end if; -- SQL fixtures; RLS still applies to clients.
  -- Let the ordinary RLS policy reject callers who are not members.
  if not private.is_member(new.diary_id) then return new; end if;
  perform 1 from public.diaries where id = new.diary_id for update;
  if not private.lock_active_member(new.diary_id,v_uid) then raise exception 'not a member' using errcode='42501'; end if;
  return new;
end;
$$;
revoke all on function private.lock_active_member_write() from public;
create trigger member_write_lock before insert on public.reactions for each row execute function private.lock_active_member_write();
create trigger member_write_lock before insert on public.comments for each row execute function private.lock_active_member_write();
create trigger member_write_lock before insert on public.photo_refs for each row execute function private.lock_active_member_write();

-- Called with the diary locked. It removes only the affected member's data.
create function private.remove_member(p_diary uuid, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_round uuid; v_number integer; v_next uuid[]; v_round_id uuid; v_current_changed boolean := false;
begin
  update public.diary_members set left_at = clock_timestamp(), exit_cleaned = true
    where diary_id = p_diary and user_id = p_user and left_at is null;
  if not found then return; end if;
  update public.invites set revoked_at = coalesce(revoked_at,clock_timestamp()), revocation_reason = 'departed'
    where diary_id = p_diary and issuer_id = p_user and used_at is null
      and (revoked_at is null or revocation_reason = 'full');
  delete from private.deletion_proposals where diary_id = p_diary;
  delete from public.reactions where diary_id = p_diary and user_id = p_user;
  delete from public.comments where diary_id = p_diary and author_id = p_user;
  delete from public.pages where diary_id = p_diary and author_id = p_user;
  delete from public.drafts where diary_id = p_diary and author_id = p_user;
  update public.diaries set next_order = array_remove(next_order, p_user),
    next_order_version = next_order_version + 1
    where id = p_diary;
  select id,number into v_round,v_number from public.rounds where diary_id = p_diary order by number desc limit 1;
  delete from public.round_turns where round_id = v_round and user_id = p_user and status = 'pending';
  v_current_changed := found;
  if not exists (select 1 from public.diary_members where diary_id = p_diary and left_at is null) then
    delete from public.diaries where id = p_diary;
  elsif v_round is not null and not exists (select 1 from public.round_turns where round_id = v_round and status = 'pending') then
    select next_order into v_next from public.diaries where id = p_diary;
    insert into public.rounds (diary_id, number) values (p_diary,v_number+1) returning id into v_round_id;
    insert into public.round_turns (round_id,diary_id,user_id,position)
      select v_round_id,p_diary,u.id,u.pos::integer from unnest(v_next) with ordinality as u(id,pos)
      join public.diary_members m on m.diary_id = p_diary and m.user_id = u.id and m.left_at is null;
    v_current_changed := true;
  end if;
  if v_current_changed then
    update public.diaries set current_order_version = current_order_version + 1 where id = p_diary;
  end if;
end;
$$;
revoke all on function private.remove_member(uuid,uuid) from public, anon, authenticated;

create function public.leave_diary(p_diary uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_member(p_diary) then return jsonb_build_object('status','invalid'); end if;
  perform 1 from public.diaries where id=p_diary for update;
  if not found or not private.lock_active_member(p_diary,auth.uid()) then return jsonb_build_object('status','invalid'); end if;
  perform private.remove_member(p_diary,auth.uid());
  return jsonb_build_object('status','left');
end;
$$;
revoke all on function public.leave_diary(uuid) from public, anon;
grant execute on function public.leave_diary(uuid) to authenticated;

-- Provisional policy: target must have been active when the operation started.
-- A concurrent block can still be recorded after the first one removes them.
create function public.block_member(p_diary uuid,p_target uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_target_active boolean;
begin
  if v_user is null or p_target is null or p_target = v_user or not private.is_member(p_diary) then
    return jsonb_build_object('status','invalid');
  end if;
  select exists(select 1 from public.diary_members where diary_id=p_diary and user_id=p_target and left_at is null)
    into v_target_active;
  if not v_target_active then return jsonb_build_object('status','invalid'); end if;
  perform 1 from public.diaries where id=p_diary for update;
  if not found or not private.lock_active_member(p_diary,v_user) then return jsonb_build_object('status','invalid'); end if;
  if not exists(select 1 from public.diary_members where diary_id=p_diary and user_id=p_target and left_at is null)
     and not exists(select 1 from public.blocks where diary_id=p_diary and blocked_id=p_target) then
    return jsonb_build_object('status','invalid');
  end if;
  insert into public.blocks(diary_id,blocker_id,blocked_id) values (p_diary,v_user,p_target)
    on conflict do nothing;
  perform private.remove_member(p_diary,p_target);
  return jsonb_build_object('status','blocked');
end;
$$;
revoke all on function public.block_member(uuid,uuid) from public, anon;
grant execute on function public.block_member(uuid,uuid) to authenticated;

create function public.list_blocked_people() returns table (diary_id uuid, blocked_id uuid)
language sql stable security definer set search_path = ''
as $$
  select b.diary_id,b.blocked_id from public.blocks b
  where b.blocker_id=auth.uid() order by b.created_at,b.diary_id,b.blocked_id;
$$;
revoke all on function public.list_blocked_people() from public, anon;
grant execute on function public.list_blocked_people() to authenticated;
create function public.unblock_member(p_diary uuid,p_target uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.blocks
      where diary_id=p_diary and blocker_id=auth.uid() and blocked_id=p_target) then
    return jsonb_build_object('status','invalid');
  end if;
  perform 1 from public.diaries where id=p_diary for update;
  if not found then return jsonb_build_object('status','invalid'); end if;
  delete from public.blocks where diary_id=p_diary and blocker_id=auth.uid() and blocked_id=p_target;
  if not found then return jsonb_build_object('status','invalid'); end if;
  return jsonb_build_object('status','unblocked');
end;
$$;
revoke all on function public.unblock_member(uuid,uuid) from public, anon;
grant execute on function public.unblock_member(uuid,uuid) to authenticated;

create or replace function public.join_diary(p_token uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_diary uuid; v_title text; v_invite public.invites%rowtype; v_count integer; v_user uuid := auth.uid();
begin
  if v_user is null then return jsonb_build_object('status', 'invalid'); end if;
  select diary_id into v_diary from public.invites where token = p_token;
  if v_diary is null then return jsonb_build_object('status', 'invalid'); end if;
  select title into v_title from public.diaries where id = v_diary for update;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  select * into v_invite from public.invites where token = p_token for update;
  if not found or v_invite.used_at is not null
     or v_invite.created_at > clock_timestamp()
     or v_invite.created_at <= clock_timestamp() - interval '24 hours'
     or not exists (select 1 from public.diary_members where diary_id = v_diary and user_id = v_invite.issuer_id and left_at is null)
     or exists (select 1 from public.blocks where diary_id = v_diary and blocked_id = v_invite.issuer_id)
  then return jsonb_build_object('status', 'invalid'); end if;
  if v_invite.revoked_at is not null and v_invite.revocation_reason <> 'full' then return jsonb_build_object('status', 'invalid'); end if;
  if exists (select 1 from public.blocks where diary_id = v_diary and blocked_id = v_user) then return jsonb_build_object('status', 'blocked'); end if;
  -- Historical departures predating cleanup remain blocked until cleaned.
  if exists (select 1 from public.diary_members where diary_id = v_diary and user_id = v_user and left_at is not null and not exit_cleaned) then return jsonb_build_object('status', 'former_member'); end if;
  if v_invite.revocation_reason = 'full' then
    return jsonb_build_object('status', 'full', 'diary_name', v_title);
  end if;
  if exists (select 1 from public.diary_members where diary_id = v_diary and user_id = v_user and left_at is null) then return jsonb_build_object('status', 'already_member'); end if;
  select count(*) into v_count from public.diary_members where diary_id = v_diary and left_at is null;
  if v_count >= 10 then return jsonb_build_object('status', 'full', 'diary_name', v_title); end if;
  insert into public.diary_members (diary_id, user_id, joined_at, left_at)
    values (v_diary, v_user, clock_timestamp(), null)
    on conflict (diary_id,user_id) do update set joined_at = excluded.joined_at, left_at = null, exit_cleaned = false;
  update public.diaries set next_order = array_append(array_remove(next_order, v_user), v_user),
    next_order_version = next_order_version + 1 where id = v_diary;
  update public.invites set used_at = clock_timestamp(), used_by = v_user where token = p_token;
  if v_count + 1 = 10 then
    update public.invites set revoked_at = clock_timestamp(), revocation_reason = 'full'
      where diary_id = v_diary and used_at is null and revoked_at is null;
  end if;
  return jsonb_build_object('status', 'joined');
end;
$$;

alter table public.round_turns drop constraint round_turns_round_id_position_key;
alter table public.round_turns add constraint round_turns_round_id_position_key unique (round_id,position) deferrable initially immediate;
create table private.order_change_events (
  id uuid primary key default gen_random_uuid(),
  diary_id uuid not null references public.diaries on delete cascade,
  actor_id uuid not null references auth.users on delete cascade,
  side text not null check (side in ('current','next')),
  version bigint not null,
  created_at timestamptz not null default now(),
  unique (diary_id,side,version)
);
revoke all on private.order_change_events from public, anon, authenticated;
create function private.order_snapshot(p_diary uuid,p_side text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_order jsonb; v_version bigint;
begin
  if p_side = 'current' then
    select current_order_version into v_version from public.diaries where id=p_diary;
    select coalesce(jsonb_agg(jsonb_build_object('user_id',t.user_id,'status',t.status,'position',t.position)
      order by t.position),'[]'::jsonb) into v_order from public.round_turns t
      where t.round_id = (select r.id from public.rounds r where r.diary_id=p_diary order by r.number desc limit 1);
  else
    select next_order_version,to_jsonb(next_order) into v_version,v_order from public.diaries where id=p_diary;
  end if;
  return jsonb_build_object('version',v_version,'order',v_order);
end;
$$;
revoke all on function private.order_snapshot(uuid,text) from public, anon, authenticated;
create function public.get_diary_order(p_diary uuid,p_side text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if p_side not in ('current','next') or p_side is null or not private.is_member(p_diary) then
    return jsonb_build_object('status','invalid');
  end if;
  perform 1 from public.diaries where id=p_diary for update;
  if not found or not private.lock_active_member(p_diary,auth.uid()) then return jsonb_build_object('status','invalid'); end if;
  return jsonb_build_object('status','ok') || private.order_snapshot(p_diary,p_side);
end;
$$;
revoke all on function public.get_diary_order(uuid,text) from public, anon;
grant execute on function public.get_diary_order(uuid,text) to authenticated;
create function public.save_diary_order(p_diary uuid,p_side text,p_base_version bigint,p_order uuid[]) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_round uuid; v_version bigint; v_old uuid[]; v_positions integer[]; v_current uuid; v_snapshot jsonb;
begin
  if p_side not in ('current','next') or p_side is null or p_order is null or p_base_version is null or not private.is_member(p_diary) then
    return jsonb_build_object('status','invalid');
  end if;
  perform 1 from public.diaries where id=p_diary for update;
  if not found or not private.lock_active_member(p_diary,auth.uid()) then return jsonb_build_object('status','invalid'); end if;
  if p_side = 'current' then
    select id into v_round from public.rounds where diary_id=p_diary order by number desc limit 1;
    select current_order_version into v_version from public.diaries where id=p_diary;
    select coalesce(array_agg(user_id order by position),'{}'::uuid[]),coalesce(array_agg(position order by position),'{}'::integer[])
      into v_old,v_positions from public.round_turns where round_id=v_round;
    select user_id into v_current from public.round_turns where round_id=v_round and status='pending' order by position limit 1;
  else
    select next_order_version,next_order into v_version,v_old from public.diaries where id=p_diary;
  end if;
  v_snapshot := private.order_snapshot(p_diary,p_side);
  if p_base_version <> v_version then return jsonb_build_object('status','conflict') || v_snapshot; end if;
  if (cardinality(p_order) > 0 and (array_ndims(p_order) <> 1 or array_lower(p_order,1) <> 1))
     or cardinality(p_order) <> cardinality(v_old)
     or (select count(distinct x) from unnest(p_order) x) <> cardinality(v_old)
     or not p_order @> v_old or not v_old @> p_order then
    return jsonb_build_object('status','invalid') || v_snapshot;
  end if;
  if p_side='current' and exists (
    select 1 from public.round_turns t join generate_subscripts(v_old,1) i on v_old[i]=t.user_id
    where t.round_id=v_round and (t.status <> 'pending' or t.user_id=v_current) and p_order[i] <> t.user_id
  ) then return jsonb_build_object('status','invalid') || v_snapshot; end if;
  if p_order = v_old then return jsonb_build_object('status','unchanged') || v_snapshot; end if;
  if p_side='current' then
    set constraints public.round_turns_round_id_position_key deferred;
    update public.round_turns t set position=x.position from unnest(p_order,v_positions) x(user_id,position)
      where t.round_id=v_round and t.user_id=x.user_id;
    set constraints public.round_turns_round_id_position_key immediate;
    update public.diaries set current_order_version=current_order_version+1 where id=p_diary returning current_order_version into v_version;
  else
    update public.diaries set next_order=p_order,next_order_version=next_order_version+1 where id=p_diary returning next_order_version into v_version;
  end if;
  insert into private.order_change_events(diary_id,actor_id,side,version) values (p_diary,auth.uid(),p_side,v_version);
  return jsonb_build_object('status','saved') || private.order_snapshot(p_diary,p_side);
end;
$$;
revoke all on function public.save_diary_order(uuid,text,bigint,uuid[]) from public, anon;
grant execute on function public.save_diary_order(uuid,text,bigint,uuid[]) to authenticated;
