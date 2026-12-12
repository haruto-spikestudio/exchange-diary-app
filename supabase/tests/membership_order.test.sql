begin;
select no_plan();
insert into auth.users (id,email) values
 ('12000000-0000-0000-0000-000000000001','member-a@example.invalid'),
 ('12000000-0000-0000-0000-000000000002','member-b@example.invalid'),
 ('12000000-0000-0000-0000-000000000003','member-c@example.invalid'),
 ('12000000-0000-0000-0000-000000000004','member-d@example.invalid');
insert into public.diaries (id,title,next_order) values ('23000000-0000-0000-0000-000000000001','membership test',array['12000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000003','12000000-0000-0000-0000-000000000004']::uuid[]);
insert into public.diary_members (diary_id,user_id) select '23000000-0000-0000-0000-000000000001',id from auth.users where email like 'member-%@example.invalid';
insert into public.rounds (id,diary_id,number) values ('34000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001',1);
insert into public.round_turns (round_id,diary_id,user_id,position,status) values
 ('34000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000001',1,'done'),
 ('34000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002',2,'pending'),
 ('34000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003',3,'pending'),
 ('34000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000004',4,'pending');
insert into public.pages(id,diary_id,author_id) values
 ('35000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003'),
 ('35000000-0000-0000-0000-000000000002','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002');
insert into public.drafts(id,diary_id,author_id) values ('45000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003');
insert into public.photo_refs(diary_id,page_id,object_name) values ('23000000-0000-0000-0000-000000000001','35000000-0000-0000-0000-000000000001','fixture/removed-page');
insert into public.photo_refs(diary_id,draft_id,object_name) values ('23000000-0000-0000-0000-000000000001','45000000-0000-0000-0000-000000000001','fixture/removed-draft');
insert into public.reactions(page_id,diary_id,user_id,reaction) values
 ('35000000-0000-0000-0000-000000000002','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003','love'),
 ('35000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002','love');
insert into public.invites(token,diary_id,issuer_id) values
 ('66000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003'),
 ('66000000-0000-0000-0000-000000000002','23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002');
insert into private.deletion_proposals(diary_id,proposed_by) values ('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000001');
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000001',true);
select is(public.save_diary_order('23000000-0000-0000-0000-000000000001','current',0,array['12000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000004','12000000-0000-0000-0000-000000000003']::uuid[])->>'status','saved','pending members reorder');
select is(public.save_diary_order('23000000-0000-0000-0000-000000000001','current',0,array['12000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000003','12000000-0000-0000-0000-000000000004']::uuid[])->>'status','conflict','stale current order rejected');
select is(public.save_diary_order('23000000-0000-0000-0000-000000000001','current',1,array['12000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000004','12000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000003']::uuid[])->>'status','invalid','current turn remains fixed');
select is(public.save_diary_order('23000000-0000-0000-0000-000000000001','next',0,array['12000000-0000-0000-0000-000000000004','12000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000003','12000000-0000-0000-0000-000000000001']::uuid[])->>'status','saved','next order has independent version');
select is(public.save_diary_order('23000000-0000-0000-0000-000000000001','next',0,array['12000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000003','12000000-0000-0000-0000-000000000004']::uuid[])->>'status','conflict','stale next order rejected');
select is(public.block_member('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003')->>'status','blocked','member can block current member');
select is((select count(*) from public.list_blocked_people()),1::bigint,'blocker lists blocked person');
select is((select to_jsonb(b) from public.list_blocked_people() b),'{"diary_id":"23000000-0000-0000-0000-000000000001","blocked_id":"12000000-0000-0000-0000-000000000003"}'::jsonb,'block list contains only identifiers needed to unblock');
reset role;
insert into public.blocks(diary_id,blocker_id,blocked_id) values ('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000004','12000000-0000-0000-0000-000000000001');
set local role authenticated;
select is((select to_jsonb(b) from public.list_blocked_people() b),'{"diary_id":"23000000-0000-0000-0000-000000000001","blocked_id":"12000000-0000-0000-0000-000000000003"}'::jsonb,'blocked caller cannot see current diary title in block list');
reset role;
delete from public.blocks where diary_id='23000000-0000-0000-0000-000000000001' and blocker_id='12000000-0000-0000-0000-000000000004' and blocked_id='12000000-0000-0000-0000-000000000001';
select is((select count(*) from public.pages where author_id='12000000-0000-0000-0000-000000000003'),0::bigint,'blocked pages deleted');
select is((select count(*) from public.reactions),0::bigint,'blocked reactions and reactions on removed page deleted');
select is((select count(*) from public.drafts where author_id='12000000-0000-0000-0000-000000000003'),0::bigint,'blocked draft deleted');
select is((select count(*) from private.photo_deletion_queue),2::bigint,'removed photo references queued');
select throws_ok($$insert into public.photo_refs (diary_id,page_id,object_name) values ('23000000-0000-0000-0000-000000000001','35000000-0000-0000-0000-000000000002','fixture/removed-page')$$,'23514','photo name already retired','removed photo name cannot be reused');
select is((select count(*) from private.deletion_proposals),0::bigint,'pending deletion proposal cancelled');
select is((select revocation_reason from public.invites where token='66000000-0000-0000-0000-000000000001'),'departed','blocked issuer invite revoked');
select is((select count(*) from private.order_change_events),2::bigint,'one event per changed order');
insert into public.blocks(diary_id,blocker_id,blocked_id) values ('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000003');
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000004',true);
select is(public.unblock_member('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003')->>'status','invalid','member cannot remove another member block');
reset role;
select is((select count(*) from public.blocks where diary_id='23000000-0000-0000-0000-000000000001' and blocked_id='12000000-0000-0000-0000-000000000003'),2::bigint,'unowned unblock preserves both blocks');
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000003',true);
select is(public.join_diary('66000000-0000-0000-0000-000000000002')->>'status','blocked','blocked user cannot rejoin');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000002',true);
select is(public.unblock_member('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003')->>'status','unblocked','first blocker can unblock');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000003',true);
select is(public.join_diary('66000000-0000-0000-0000-000000000002')->>'status','blocked','remaining block still prevents rejoin');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000001',true);
select is(public.leave_diary('23000000-0000-0000-0000-000000000001')->>'status','left','blocker can leave');
select is((select count(*) from public.list_blocked_people()),1::bigint,'former member can still list their blocks');
select is((select to_jsonb(b) from public.list_blocked_people() b),'{"diary_id":"23000000-0000-0000-0000-000000000001","blocked_id":"12000000-0000-0000-0000-000000000003"}'::jsonb,'former member cannot see current diary title in block list');
reset role;
insert into public.blocks(diary_id,blocker_id,blocked_id) values ('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000004','12000000-0000-0000-0000-000000000001');
set local role authenticated;
select is((select to_jsonb(b) from public.list_blocked_people() b),'{"diary_id":"23000000-0000-0000-0000-000000000001","blocked_id":"12000000-0000-0000-0000-000000000003"}'::jsonb,'blocked former member cannot see current diary title in block list');
select is(public.unblock_member('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003')->>'status','unblocked','former member can unblock in settings');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000003',true);
select is(public.join_diary('66000000-0000-0000-0000-000000000002')->>'status','joined','cleaned user can rejoin after all unblock');
select is(public.get_diary_order('23000000-0000-0000-0000-000000000001','next')->'order'->>-1,'12000000-0000-0000-0000-000000000003','rejoining member is last next round');
reset role;
insert into public.diaries(id,title,next_order) values ('23000000-0000-0000-0000-000000000003','late departure',array['12000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000003','12000000-0000-0000-0000-000000000004']::uuid[]);
insert into public.diary_members(diary_id,user_id) select '23000000-0000-0000-0000-000000000003',id from auth.users where email like 'member-%@example.invalid';
insert into public.rounds(id,diary_id,number) values ('34000000-0000-0000-0000-000000000003','23000000-0000-0000-0000-000000000003',1);
insert into public.round_turns(round_id,diary_id,user_id,position) values
 ('34000000-0000-0000-0000-000000000003','23000000-0000-0000-0000-000000000003','12000000-0000-0000-0000-000000000001',1),
 ('34000000-0000-0000-0000-000000000003','23000000-0000-0000-0000-000000000003','12000000-0000-0000-0000-000000000002',2),
 ('34000000-0000-0000-0000-000000000003','23000000-0000-0000-0000-000000000003','12000000-0000-0000-0000-000000000003',3);
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000004',true);
select is(public.leave_diary('23000000-0000-0000-0000-000000000003')->>'status','left','late joiner leaves current round untouched');
reset role;
select is((select current_order_version from public.diaries where id='23000000-0000-0000-0000-000000000003'),0::bigint,'late joiner exit does not invalidate current order');
select is((select next_order_version from public.diaries where id='23000000-0000-0000-0000-000000000003'),1::bigint,'late joiner exit invalidates next order');
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000001',true);
select is(public.save_diary_order('23000000-0000-0000-0000-000000000003','current',0,array['12000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003','12000000-0000-0000-0000-000000000002']::uuid[])->>'status','saved','current order edit survives late joiner exit');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000003',true);
select is(public.leave_diary('23000000-0000-0000-0000-000000000003')->>'status','left','pending current-round member leaves');
reset role;
select is((select current_order_version from public.diaries where id='23000000-0000-0000-0000-000000000003'),2::bigint,'pending member exit advances current order version');
insert into public.diaries(id,title,next_order) values ('23000000-0000-0000-0000-000000000002','leave test',array['12000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002']::uuid[]);
insert into public.diary_members(diary_id,user_id) values ('23000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000001'),('23000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000002');
insert into public.rounds(id,diary_id,number) values ('34000000-0000-0000-0000-000000000002','23000000-0000-0000-0000-000000000002',1);
insert into public.round_turns(round_id,diary_id,user_id,position,status) values
 ('34000000-0000-0000-0000-000000000002','23000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000001',1,'done'),
 ('34000000-0000-0000-0000-000000000002','23000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000002',2,'pending');
insert into public.pages(id,diary_id,author_id) values ('35000000-0000-0000-0000-000000000003','23000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000001');
insert into public.reactions(page_id,diary_id,user_id,reaction) values ('35000000-0000-0000-0000-000000000003','23000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000002','love');
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000002',true);
select is(public.leave_diary('23000000-0000-0000-0000-000000000002')->>'status','left','pending member leaves voluntarily');
reset role;
select is((select count(*) from public.reactions where diary_id='23000000-0000-0000-0000-000000000002'),0::bigint,'voluntary exit removes reactions on other pages');
select is((select max(number) from public.rounds where diary_id='23000000-0000-0000-0000-000000000002'),2,'round advances when all remaining turns are done');
select is((select current_order_version from public.diaries where id='23000000-0000-0000-0000-000000000002'),1::bigint,'round transition invalidates current order');
select is((select user_id from public.round_turns where round_id=(select id from public.rounds where diary_id='23000000-0000-0000-0000-000000000002' and number=2)),'12000000-0000-0000-0000-000000000001'::uuid,'next round contains remaining member');
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000001',true);
select is(public.leave_diary('23000000-0000-0000-0000-000000000002')->>'status','left','last member leaves');
reset role;
select is((select count(*) from public.diaries where id='23000000-0000-0000-0000-000000000002'),0::bigint,'last exit deletes diary');
select * from finish();
rollback;
