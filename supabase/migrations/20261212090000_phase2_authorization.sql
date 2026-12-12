-- Local prototype only. Operations without an explicit policy are denied.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.diaries (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  created_at timestamptz not null default now()
);
create table public.diary_members (
  diary_id uuid not null references public.diaries on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (diary_id, user_id)
);
create table public.blocks (
  diary_id uuid not null references public.diaries on delete cascade,
  blocker_id uuid not null references auth.users on delete cascade,
  blocked_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (diary_id, blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create function private.is_member(p_diary_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.diary_members m
    where m.diary_id = p_diary_id and m.user_id = (select auth.uid()) and m.left_at is null)
    and not exists (select 1 from public.blocks b
    where b.diary_id = p_diary_id and b.blocked_id = (select auth.uid()));
$$;
revoke all on function private.is_member(uuid) from public;
grant execute on function private.is_member(uuid) to authenticated;

create table public.rounds (
  id uuid primary key default gen_random_uuid(),
  diary_id uuid not null references public.diaries on delete cascade,
  number integer not null check (number > 0),
  unique (diary_id, number), unique (id, diary_id)
);
create table public.round_turns (
  round_id uuid not null,
  diary_id uuid not null,
  user_id uuid not null,
  position integer not null check (position > 0),
  status text not null default 'pending' check (status in ('pending', 'done', 'skipped')),
  primary key (round_id, user_id), unique (round_id, position),
  foreign key (round_id, diary_id) references public.rounds (id, diary_id) on delete cascade,
  foreign key (diary_id, user_id) references public.diary_members on delete cascade
);
create table public.pages (
  id uuid primary key default gen_random_uuid(),
  diary_id uuid not null references public.diaries on delete cascade,
  author_id uuid not null references auth.users on delete cascade,
  content jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (id, diary_id)
);
create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  diary_id uuid not null references public.diaries on delete cascade,
  author_id uuid not null references auth.users on delete cascade,
  content jsonb not null default '{}',
  unique (diary_id, author_id), unique (id, diary_id)
);
create table public.invites (
  token uuid primary key default gen_random_uuid(),
  diary_id uuid not null references public.diaries on delete cascade,
  issuer_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revocation_reason text check (revocation_reason in ('manual', 'full')),
  used_at timestamptz,
  used_by uuid references auth.users,
  check ((revoked_at is null) = (revocation_reason is null)),
  check ((used_at is null) = (used_by is null))
);
create table public.reactions (
  page_id uuid not null,
  diary_id uuid not null,
  user_id uuid not null references auth.users on delete cascade,
  reaction text not null,
  primary key (page_id, user_id, reaction),
  foreign key (page_id, diary_id) references public.pages (id, diary_id) on delete cascade
);
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null,
  diary_id uuid not null,
  author_id uuid not null references auth.users on delete cascade,
  -- Provisional code-point check, pending a decision on grapheme counting.
  body text not null check (char_length(body) between 1 and 200),
  foreign key (page_id, diary_id) references public.pages (id, diary_id) on delete cascade
);
create table public.photo_refs (
  id uuid primary key default gen_random_uuid(),
  diary_id uuid not null references public.diaries on delete cascade,
  page_id uuid,
  draft_id uuid,
  object_name text not null unique,
  check ((page_id is null) <> (draft_id is null)),
  foreign key (page_id, diary_id) references public.pages (id, diary_id) on delete cascade,
  foreign key (draft_id, diary_id) references public.drafts (id, diary_id) on delete cascade
);
create function private.limit_photos() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_count integer;
begin
  if new.draft_id is not null then
    perform 1 from public.drafts where id = new.draft_id for no key update;
    select count(*) into v_count from public.photo_refs where draft_id = new.draft_id and id <> new.id;
  else
    perform 1 from public.pages where id = new.page_id for no key update;
    select count(*) into v_count from public.photo_refs where page_id = new.page_id and id <> new.id;
  end if;
  if v_count >= 5 then raise exception 'photo limit exceeded' using errcode = '23514'; end if;
  return new;
end;
$$;
revoke all on function private.limit_photos() from public;
-- AFTER runs only after the INSERT/UPDATE RLS checks have accepted the row.
-- NO KEY UPDATE serializes counts without conflicting with the FK key-share locks.
create trigger photo_limit after insert or update of draft_id, page_id on public.photo_refs
for each row execute function private.limit_photos();

-- The diary lock must also be used by future exit, block and invite-revoke RPCs.
create function public.join_diary(p_token uuid) returns jsonb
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
  -- Until exit cleanup and invite revocation exist, old members must not regain access.
  if exists (select 1 from public.diary_members where diary_id = v_diary and user_id = v_user and left_at is not null) then return jsonb_build_object('status', 'former_member'); end if;
  if v_invite.revocation_reason = 'full' then
    return jsonb_build_object('status', 'full', 'diary_name', v_title);
  end if;
  if exists (select 1 from public.diary_members where diary_id = v_diary and user_id = v_user and left_at is null) then return jsonb_build_object('status', 'already_member'); end if;
  select count(*) into v_count from public.diary_members where diary_id = v_diary and left_at is null;
  if v_count >= 10 then return jsonb_build_object('status', 'full', 'diary_name', v_title); end if;
  insert into public.diary_members (diary_id, user_id, joined_at, left_at)
    values (v_diary, v_user, clock_timestamp(), null);
  update public.invites set used_at = clock_timestamp(), used_by = v_user where token = p_token;
  if v_count + 1 = 10 then
    update public.invites set revoked_at = clock_timestamp(), revocation_reason = 'full'
      where diary_id = v_diary and used_at is null and revoked_at is null;
  end if;
  return jsonb_build_object('status', 'joined');
end;
$$;
revoke all on function public.join_diary(uuid) from public, anon;
grant execute on function public.join_diary(uuid) to authenticated;

alter table public.diaries enable row level security;
alter table public.diary_members enable row level security;
alter table public.blocks enable row level security;
alter table public.rounds enable row level security;
alter table public.round_turns enable row level security;
alter table public.pages enable row level security;
alter table public.drafts enable row level security;
alter table public.invites enable row level security;
alter table public.reactions enable row level security;
alter table public.comments enable row level security;
alter table public.photo_refs enable row level security;

create policy diaries_read on public.diaries for select to authenticated using (private.is_member(id));
create policy members_read on public.diary_members for select to authenticated using (private.is_member(diary_id));
create policy blocks_read on public.blocks for select to authenticated using (blocker_id = (select auth.uid()) and private.is_member(diary_id));
create policy rounds_read on public.rounds for select to authenticated using (private.is_member(diary_id));
create policy turns_read on public.round_turns for select to authenticated using (private.is_member(diary_id));
create policy pages_read on public.pages for select to authenticated using (private.is_member(diary_id));
create policy pages_delete on public.pages for delete to authenticated using (author_id = (select auth.uid()) and private.is_member(diary_id));
create policy drafts_read on public.drafts for select to authenticated using (author_id = (select auth.uid()) and private.is_member(diary_id));
create policy drafts_insert on public.drafts for insert to authenticated with check (author_id = (select auth.uid()) and private.is_member(diary_id));
create policy drafts_update on public.drafts for update to authenticated using (author_id = (select auth.uid()) and private.is_member(diary_id)) with check (author_id = (select auth.uid()) and private.is_member(diary_id));
create policy drafts_delete on public.drafts for delete to authenticated using (author_id = (select auth.uid()) and private.is_member(diary_id));
create policy invites_read on public.invites for select to authenticated using (issuer_id = (select auth.uid()) and private.is_member(diary_id));
create policy reactions_read on public.reactions for select to authenticated using (private.is_member(diary_id));
create policy reactions_insert on public.reactions for insert to authenticated with check (user_id = (select auth.uid()) and private.is_member(diary_id));
create policy reactions_delete on public.reactions for delete to authenticated using (user_id = (select auth.uid()) and private.is_member(diary_id));
create policy comments_read on public.comments for select to authenticated using (private.is_member(diary_id));
create policy comments_insert on public.comments for insert to authenticated with check (author_id = (select auth.uid()) and private.is_member(diary_id));
create policy comments_delete on public.comments for delete to authenticated using (author_id = (select auth.uid()) and private.is_member(diary_id));
create policy photos_read on public.photo_refs for select to authenticated using (
  private.is_member(diary_id) and (page_id is not null or exists
    (select 1 from public.drafts d where d.id = draft_id and d.author_id = (select auth.uid())))
);
create policy photos_insert on public.photo_refs for insert to authenticated with check (
  page_id is null and private.is_member(diary_id)
  and object_name = (select auth.uid())::text || '/' || id::text
  and exists (select 1 from public.drafts d where d.id = draft_id and d.author_id = (select auth.uid()))
);

insert into storage.buckets (id, name, public) values ('diary-photos', 'diary-photos', false);
-- Limit by API operation as SELECT by itself would also permit signing URLs.
create policy photo_download on storage.objects for select to authenticated using (
  bucket_id = 'diary-photos' and storage.allow_only_operation('object.get_authenticated')
  and exists (select 1 from public.photo_refs p where p.object_name = name)
);
create policy photo_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'diary-photos' and storage.allow_only_operation('object.upload')
  and exists (select 1 from public.photo_refs p join public.drafts d on d.id = p.draft_id
              where p.object_name = name and d.author_id = (select auth.uid()))
);
-- The owner can remove an object while it is still attached to their draft.
create policy photo_delete_read on storage.objects for select to authenticated using (
  bucket_id = 'diary-photos' and storage.allow_only_operation('object.delete_many')
  and exists (select 1 from public.photo_refs p join public.drafts d on d.id = p.draft_id
              where p.object_name = name and d.author_id = (select auth.uid()))
);
create policy photo_delete on storage.objects for delete to authenticated using (
  bucket_id = 'diary-photos' and storage.allow_only_operation('object.delete_many')
  and exists (select 1 from public.photo_refs p join public.drafts d on d.id = p.draft_id
              where p.object_name = name and d.author_id = (select auth.uid()))
);
