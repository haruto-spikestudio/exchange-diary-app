-- Retain tombstones even after a successful delete: a previously authorized
-- upload can finish after the reference was removed. Periodic rechecks remove it.
create table private.photo_deletion_queue (
  object_name text primary key,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  last_error text,
  last_success_at timestamptz
);
revoke all on private.photo_deletion_queue from public, anon, authenticated;
create function private.queue_removed_photo() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('photo:' || old.object_name, 0));
  insert into private.photo_deletion_queue (object_name) values (old.object_name)
  on conflict (object_name) do update set next_attempt_at = pg_catalog.now();
  return old;
end;
$$;
revoke all on function private.queue_removed_photo() from public;
create trigger queue_removed_photo after delete on public.photo_refs
for each row execute function private.queue_removed_photo();
create trigger queue_replaced_photo after update of object_name on public.photo_refs
for each row when (old.object_name is distinct from new.object_name) execute function private.queue_removed_photo();
create function private.reject_deleted_photo_name() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('photo:' || new.object_name, 0));
  if exists (select 1 from private.photo_deletion_queue where object_name = new.object_name) then
    raise exception 'photo name already retired' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.reject_deleted_photo_name() from public;
-- AFTER ensures RLS has accepted the row before consulting the tombstone.
create trigger reject_deleted_photo_name after insert or update of object_name on public.photo_refs
for each row execute function private.reject_deleted_photo_name();
-- Direct object deletion leaves a live DB reference, so retire the reference first.
drop policy photo_delete_read on storage.objects;
drop policy photo_delete on storage.objects;
create function public.remove_draft_photo(p_photo_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_diary uuid; v_user uuid := auth.uid();
begin
  select p.diary_id into v_diary from public.photo_refs p join public.drafts d on d.id = p.draft_id
    where p.id = p_photo_id and d.author_id = v_user;
  if v_diary is null then return jsonb_build_object('status','invalid'); end if;
  perform 1 from public.diaries where id = v_diary for update;
  if not found or not private.lock_active_member(v_diary, v_user) then return jsonb_build_object('status','invalid'); end if;
  delete from public.photo_refs p using public.drafts d
    where p.id = p_photo_id and p.draft_id = d.id and d.author_id = v_user;
  if not found then return jsonb_build_object('status','invalid'); end if;
  return jsonb_build_object('status','queued');
end;
$$;
revoke all on function public.remove_draft_photo(uuid) from public, anon;
grant execute on function public.remove_draft_photo(uuid) to authenticated;
