begin;
select no_plan();
insert into auth.users (id,email) values
 ('11000000-0000-0000-0000-000000000001','draft-one@example.invalid'),
 ('11000000-0000-0000-0000-000000000002','draft-two@example.invalid');
insert into public.diaries (id,title) values ('22000000-0000-0000-0000-000000000001','draft test');
insert into public.diary_members (diary_id,user_id) values
 ('22000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001'),
 ('22000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000002');
insert into public.rounds (id,diary_id,number) values ('33000000-0000-0000-0000-000000000001','22000000-0000-0000-0000-000000000001',1);
insert into public.round_turns (round_id,diary_id,user_id,position) values
 ('33000000-0000-0000-0000-000000000001','22000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001',1),
 ('33000000-0000-0000-0000-000000000001','22000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000002',2);
insert into public.drafts (id,diary_id,author_id) values ('44000000-0000-0000-0000-000000000001','22000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001');
set local role authenticated;
select set_config('request.jwt.claim.sub','11000000-0000-0000-0000-000000000001',true);
select is(public.open_draft('22000000-0000-0000-0000-000000000001')->>'status','ok','current turn may open own draft');
select is(public.save_draft('44000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000001',0,'offline','{"text":"one"}'),'{"status":"saved","version":1,"overwritten":false}'::jsonb,'matching offline version saves');
select is(public.save_draft('44000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000001',0,'offline','{"text":"one"}'),'{"status":"saved","version":1,"overwritten":false}'::jsonb,'retry is idempotent');
select is(public.save_draft('44000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000001',0,'offline','{"text":"different"}')->>'status','request_id_reused','request id cannot be reused for different content');
select is(public.save_draft('44000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000002',0,'offline','{"text":"local"}'),'{"status":"conflict","version":1,"content":{"text":"one"}}'::jsonb,'offline conflict returns cloud copy');
select is(public.save_draft('44000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000003',0,'online','{"text":"online"}'),'{"status":"saved","version":2,"overwritten":true}'::jsonb,'online stale save wins and reports overwrite');
select is(public.save_draft('44000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000004',1,'offline','{"text":"local"}')->>'status','conflict','confirmation uses current version again');
select is(public.save_draft('44000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000005',2,'offline','{"text":"local"}')->>'version','3','confirmed overwrite succeeds at matching version');
select set_config('request.jwt.claim.sub','11000000-0000-0000-0000-000000000002',true);
select is(public.open_draft('22000000-0000-0000-0000-000000000001')->>'status','invalid','other member cannot start outside their turn');
select is(public.save_draft('44000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000006',3,'online','{}')->>'status','invalid','other member cannot save draft');
reset role;
update public.round_turns set status='done' where user_id='11000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','11000000-0000-0000-0000-000000000001',true);
select is(public.save_draft('44000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000007',3,'online','{}')->>'status','invalid','former turn cannot save stale draft');
reset role;
delete from public.drafts where id='44000000-0000-0000-0000-000000000001';
set local role authenticated;
select is(public.save_draft('44000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000005',2,'offline','{"text":"local"}')->>'status','invalid','retry cannot resurrect deleted draft');
select * from finish();
rollback;
