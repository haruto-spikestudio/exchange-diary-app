begin;
select no_plan();

-- Fixtures are created by the test runner; assertions below use client roles.
insert into auth.users (id, email) values
 ('10000000-0000-0000-0000-000000000001','one@example.invalid'),
 ('10000000-0000-0000-0000-000000000002','two@example.invalid'),
 ('10000000-0000-0000-0000-000000000003','outsider@example.invalid'),
 ('10000000-0000-0000-0000-000000000004','left@example.invalid'),
 ('10000000-0000-0000-0000-000000000005','blocked@example.invalid');
insert into public.diaries (id, title) values ('20000000-0000-0000-0000-000000000001','fixture diary');
insert into public.diary_members (diary_id,user_id,left_at) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',null),
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002',null),
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004',now()),
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000005',now());
insert into public.blocks (diary_id,blocker_id,blocked_id) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000005');
insert into public.pages (id,diary_id,author_id,content) values
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','{}');
insert into public.drafts (id,diary_id,author_id) values
 ('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001');
insert into public.photo_refs (id,diary_id,page_id,object_name) values
 ('50000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','fixture/page');
insert into public.photo_refs (id,diary_id,draft_id,object_name) values
 ('50000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','fixture/draft');
insert into storage.objects (bucket_id,name) values ('diary-photos','fixture/page'),('diary-photos','fixture/draft');
insert into public.invites (token,diary_id,issuer_id,created_at,revoked_at) values
 ('60000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',now(),null),
 ('60000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',now() - interval '25 hours',null),
 ('60000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',now(),now());

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
select is((select count(*) from public.diaries),1::bigint,'member reads diary');
select is((select count(*) from public.pages),1::bigint,'member reads pages');
select is((select count(*) from public.drafts),1::bigint,'owner reads own draft');
select lives_ok($$update public.drafts set content='{"owner":true}' where id='40000000-0000-0000-0000-000000000001'$$,'owner updates draft');
select lives_ok($$insert into public.comments (page_id,diary_id,author_id,body) values ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',repeat('x',200))$$,'200 character comment accepted');
select throws_ok($$insert into public.comments (page_id,diary_id,author_id,body) values ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',repeat('x',201))$$,'23514',null,'201 character comment rejected');
select is(public.join_diary('60000000-0000-0000-0000-000000000001'),'already_member','existing member does not consume invite');
select set_config('storage.operation','object.get_authenticated',true);
select is((select count(*) from storage.objects where bucket_id='diary-photos'),2::bigint,'owner can download page and own draft photos');
select set_config('storage.operation','object.sign',true);
select is((select count(*) from storage.objects where bucket_id='diary-photos'),0::bigint,'signed URL operation is denied');
select set_config('storage.operation','object.sign_many',true);
select is((select count(*) from storage.objects where bucket_id='diary-photos'),0::bigint,'batch signed URL operation is denied');

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated"}',true);
select is((select count(*) from public.drafts),0::bigint,'another member cannot read draft');
with changed as (update public.drafts set content='{}' returning 1)
select is((select count(*) from changed),0::bigint,'another member cannot update draft');
select set_config('storage.operation','object.get_authenticated',true);
select is((select count(*) from storage.objects where bucket_id='diary-photos'),1::bigint,'another member reads page photo only');

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000003","role":"authenticated"}',true);
select is((select count(*) from public.diaries),0::bigint,'outsider cannot read diary');
select is((select count(*) from public.pages),0::bigint,'outsider cannot read page');
select is((select count(*) from storage.objects where bucket_id='diary-photos'),0::bigint,'outsider cannot read photos');
select throws_ok($$insert into public.drafts (diary_id,author_id) values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003')$$,'42501',null,'outsider cannot create draft');
select is(public.join_diary('60000000-0000-0000-0000-000000000002'),'invalid','expired invite rejected');
select is(public.join_diary('60000000-0000-0000-0000-000000000003'),'invalid','revoked invite rejected');

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000004","role":"authenticated"}',true);
select is((select count(*) from public.diaries),0::bigint,'former member cannot read diary');
select is((select count(*) from storage.objects where bucket_id='diary-photos'),0::bigint,'former member cannot download photos');
select throws_ok($$insert into public.comments (page_id,diary_id,author_id,body) values ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','no')$$,'42501',null,'former member cannot write comment');

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000005","role":"authenticated"}',true);
select is((select count(*) from public.diaries),0::bigint,'blocked user cannot read diary');
select is((select count(*) from storage.objects where bucket_id='diary-photos'),0::bigint,'blocked user cannot read photos');
select is(public.join_diary('60000000-0000-0000-0000-000000000001'),'blocked','blocked user cannot join');
select throws_ok($$insert into public.drafts (diary_id,author_id) values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000005')$$,'42501',null,'blocked user cannot write draft');

reset role;
select is((select used_at from public.invites where token='60000000-0000-0000-0000-000000000001'),null::timestamptz,'failed attempts do not consume invite');
set local role anon;
select is((select count(*) from public.diaries),0::bigint,'anonymous user cannot read diaries');
select * from finish();
rollback;
