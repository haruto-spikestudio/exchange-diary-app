-- Draft updates must pass through the serialized versioned API.
alter table public.drafts add column version bigint not null default 0 check (version >= 0);
drop policy drafts_insert on public.drafts;
drop policy drafts_update on public.drafts;

-- The ledger is not exposed to clients; it persists after a draft is deleted.
create table private.draft_requests (
  author_id uuid not null references auth.users on delete cascade,
  request_id uuid not null,
  draft_id uuid not null,
  base_version bigint not null,
  mode text not null,
  content jsonb not null,
  result jsonb not null,
  primary key (author_id, request_id)
);
revoke all on private.draft_requests from public, anon, authenticated;
create function private.forget_draft_requests() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.draft_requests where draft_id = old.id and author_id = old.author_id;
  return old;
end;
$$;
revoke all on function private.forget_draft_requests() from public;
create trigger forget_draft_requests after delete on public.drafts
for each row execute function private.forget_draft_requests();

-- Only the current turn owner can start a draft. The server creates a fresh ID;
-- an old client cannot recreate a deleted or submitted draft by supplying its ID.
create function public.open_draft(p_diary_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_draft public.drafts%rowtype; v_user uuid := auth.uid();
begin
  if v_user is null or not private.is_member(p_diary_id) then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform 1 from public.diaries where id = p_diary_id for update;
  if not found or v_user is null or not private.lock_active_member(p_diary_id, v_user) then
    return jsonb_build_object('status', 'invalid');
  end if;
  if not exists (
    select 1 from public.round_turns t
    where t.round_id = (select r.id from public.rounds r where r.diary_id = p_diary_id order by r.number desc limit 1)
      and t.user_id = v_user and t.status = 'pending'
      and t.position = (select min(t2.position) from public.round_turns t2
                        where t2.round_id = t.round_id and t2.status = 'pending')
  ) then return jsonb_build_object('status', 'invalid'); end if;
  insert into public.drafts (diary_id, author_id) values (p_diary_id, v_user)
    on conflict (diary_id, author_id) do nothing;
  -- A direct DELETE may commit after ON CONFLICT and before this read. Lock an
  -- existing row through the response, or explicitly fail if it disappeared.
  select * into v_draft from public.drafts where diary_id = p_diary_id and author_id = v_user for update;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  return jsonb_build_object('status', 'ok', 'draft_id', v_draft.id, 'version', v_draft.version, 'content', v_draft.content);
end;
$$;
revoke all on function public.open_draft(uuid) from public, anon;
grant execute on function public.open_draft(uuid) to authenticated;

-- Online saves win in arrival order and report overwrites; offline and confirmed
-- overwrites both compare the base version, so a changed cloud copy is rechecked.
create function public.save_draft(p_draft_id uuid, p_request_id uuid, p_base_version bigint, p_mode text, p_content jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_draft public.drafts%rowtype; v_prior private.draft_requests%rowtype;
        v_user uuid := auth.uid(); v_diary uuid; v_result jsonb;
begin
  if v_user is null or p_request_id is null or p_base_version is null or p_base_version < 0
    or p_mode not in ('online','offline') or p_mode is null or p_content is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- The same request ID must serialize even when it is reused for another diary.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text || ':' || p_request_id::text, 0));
  select diary_id into v_diary from public.drafts where id = p_draft_id and author_id = v_user;
  if v_diary is null then return jsonb_build_object('status', 'invalid'); end if;
  perform 1 from public.diaries where id = v_diary for update;
  if not found or not private.lock_active_member(v_diary, v_user) then return jsonb_build_object('status', 'invalid'); end if;
  select * into v_draft from public.drafts where id = p_draft_id and author_id = v_user for update;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  if not exists (
    select 1 from public.round_turns t
    where t.round_id = (select r.id from public.rounds r where r.diary_id = v_diary order by r.number desc limit 1)
      and t.user_id = v_user and t.status = 'pending'
      and t.position = (select min(t2.position) from public.round_turns t2
                        where t2.round_id = t.round_id and t2.status = 'pending')
  ) then return jsonb_build_object('status', 'invalid'); end if;
  select * into v_prior from private.draft_requests where author_id = v_user and request_id = p_request_id;
  if found then
    if v_prior.draft_id <> p_draft_id or v_prior.base_version <> p_base_version
       or v_prior.mode <> p_mode or v_prior.content <> p_content then
      return jsonb_build_object('status', 'request_id_reused');
    end if;
    return v_prior.result;
  end if;
  if p_mode = 'offline' and v_draft.version <> p_base_version then
    v_result := jsonb_build_object('status', 'conflict', 'version', v_draft.version, 'content', v_draft.content);
  else
    update public.drafts set content = p_content, version = version + 1 where id = p_draft_id
      returning * into v_draft;
    v_result := jsonb_build_object('status', 'saved', 'version', v_draft.version,
                                   'overwritten', p_base_version <> v_draft.version - 1);
  end if;
  insert into private.draft_requests values (v_user, p_request_id, p_draft_id, p_base_version, p_mode, p_content, v_result);
  return v_result;
end;
$$;
revoke all on function public.save_draft(uuid, uuid, bigint, text, jsonb) from public, anon;
grant execute on function public.save_draft(uuid, uuid, bigint, text, jsonb) to authenticated;
