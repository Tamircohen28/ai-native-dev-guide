-- Tests for migrations/, against an empty local Postgres (never a live project):
--   createdb guide_test && psql -d guide_test -v ON_ERROR_STOP=1 -f site/backend/test.sql
\set QUIET on
\set VERBOSITY terse
-- Just enough of Supabase: roles, auth.users, auth.identities, auth.uid().
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key);
create table auth.identities (user_id uuid, provider text, provider_id text, identity_data jsonb);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
-- Supabase's default: anything new in public is executable by the API roles.
alter default privileges in schema public grant execute on functions to anon, authenticated;

\ir migrations/0001_guide.sql

create schema t;
create function t.act(n int) returns void language sql as
  $$ select set_config('request.uid', case when n = 0 then '' else lpad(n::text, 8, '0') || '-0000-0000-0000-000000000000' end, false) $$;
create function t.ok(cond boolean, what text) returns void language plpgsql as
  $$ begin if cond is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok   %', what; end $$;
create function t.throws(q text, pattern text, what text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm ~ pattern then raise notice 'ok   %', what; return; end if;
    raise exception 'FAILED: % (got: %)', what, sqlerrm;
  end;
  raise exception 'FAILED: % (no error)', what;
end $$;
grant usage on schema t to anon, authenticated;

insert into auth.users select (lpad(n::text, 8, '0') || '-0000-0000-0000-000000000000')::uuid from generate_series(1, 6) n;
insert into auth.identities
  select id, case when id::text like '00000006%' then 'google' else 'github' end, left(id::text, 8),
    jsonb_build_object('user_name', 'user' || right(left(id::text, 8), 1), 'avatar_url', 'https://avatars.githubusercontent.com/u/1', 'email', 'private@example.com')
  from auth.users;
insert into guide.admins values ('00000005');
grant select on auth.users to anon;

-- Visitors
set role anon;
select t.act(0);
select t.ok(guide_reels() = '{}', 'a visitor can read reels');
select t.ok(guide_leaderboard() = '[]', 'a visitor can read the leaderboard');
select t.throws('select guide_comment(1, ''hi'')', 'permission denied', 'a visitor cannot comment');
select t.throws('select guide_me()', 'permission denied', 'a visitor has no profile');
select t.throws('select * from guide.profiles', 'permission denied', 'tables are not readable by visitors');
reset role; set role authenticated;
select t.throws('select * from guide.profiles', 'permission denied', 'tables are not readable by signed-in users');
select t.throws('select guide.flag_for(''a'', ''b'')', 'permission denied', 'helpers are not callable');
select t.throws('select guide_me()', 'Sign in first', 'no uid, no profile');
select t.act(6);
select t.throws('select guide_me()', 'GitHub', 'a user of the other app is not published');

-- Reels and comments
select t.act(1);
select t.ok(guide_me() ->> 'handle' = 'user1', 'profile comes from the GitHub identity');
select t.ok(guide_me()::text !~ 'private@', 'the email is never returned');
select t.ok(guide_like_reel(1, true) = 1 and guide_like_reel(1, true) = 1, 'liking twice counts once');
select t.ok((guide_reels() -> '1' ->> 'liked')::boolean, 'my like shows');
select t.ok(guide_comment(1, E'  <b>hello</b>\u202e ') ->> 'body' = '<b>hello</b>', 'a comment is trimmed, stored as text');
select t.throws('select guide_comment(1, ''  '')', '1 to 500', 'an empty comment is refused');
select t.throws('select guide_comment(1, repeat(''x'', 501))', '1 to 500', 'a long comment is refused');
select t.act(2);
select t.ok((guide_comment(1, 'reply', 1) ->> 'parent')::int = 1, 'a reply joins the thread');
select t.ok((guide_comment(1, 'reply to reply', 2) ->> 'parent')::int = 1, 'a nested reply joins the same thread');
select t.throws('select guide_comment(2, ''x'', 1)', 'gone', 'a reply must be on the same reel');
select t.ok(guide_like_comment(1, true) = 1, 'a comment can be liked');
select t.ok(jsonb_array_length(guide_comments(1) -> 0 -> 'replies') = 2, 'threads carry their replies');
select t.ok((guide_comments(1) -> 0 ->> 'liked')::boolean and not (guide_comments(1) -> 0 ->> 'can_delete')::boolean, 'liked, but not mine to delete');
select guide_delete_comment(1);
select t.ok(jsonb_array_length(guide_comments(1)) = 1, 'I cannot delete someone else''s comment');
select guide_comment(3, 'c1'); select guide_comment(3, 'c2'); select guide_comment(3, 'c3');
select t.throws('select guide_comment(3, ''c4'')', 'very fast', 'comments are rate limited');
select guide_report_comment(1);
select t.act(3); select guide_report_comment(1);
select t.ok(jsonb_array_length(guide_comments(1)) = 1, 'two reports do not hide a comment');
select t.act(4); select guide_report_comment(1);
select t.ok(guide_comments(1) = '[]' and (guide_reels() -> '1' ->> 'comments')::int = 0, 'three reports hide the thread');
select t.act(5); select guide_me() \g /dev/null
select t.ok((guide_comments(3) -> 0 ->> 'can_delete')::boolean, 'the owner can delete any comment');
select guide_delete_comment(5);
select t.ok(jsonb_array_length(guide_comments(3)) = 2, 'and does');

-- CTF
reset role;
create temp table flags as select p.handle, c.id, guide.flag_for(p.seed, c.id) as flag from guide.profiles p, guide.challenges c;
grant select on flags to authenticated;
set role authenticated;
select t.act(1);
select t.ok(guide_submit('first-steps', 'FLAG{nope}') = '{"correct": false}', 'a wrong flag is wrong');
select t.ok(guide_submit('first-steps', (select flag from flags where handle = 'user2' and id = 'first-steps')) = '{"correct": false}', 'a friend''s flag does not work');
select t.ok((guide_submit('first-steps', (select flag from flags where handle = 'user1' and id = 'first-steps'), 1) ->> 'points')::int = 40, 'one hint costs a fifth');
select t.ok((guide_submit('first-steps', (select flag from flags where handle = 'user1' and id = 'first-steps'), 0) ->> 'points')::int = 40, 'a second solve changes nothing');
select t.act(2);
select guide_submit('agent-heist', (select flag from flags where handle = 'user2' and id = 'agent-heist'));
select t.ok(guide_leaderboard() -> 0 ->> 'handle' = 'user2' and (guide_leaderboard() -> 0 ->> 'me')::boolean, 'the leaderboard ranks by points');
do $$ begin for i in 1..19 loop perform guide_submit('first-steps', 'x'); end loop; end $$;
select t.throws('select guide_submit(''first-steps'', ''x'')', 'Too many', 'guessing is rate limited');

-- Duels
select t.act(1);
create temp table duel as select guide_duel_create() ->> 'code' as code;
grant select on duel to anon;
select t.ok(guide_duel(code) ->> 'status' = 'waiting' and guide_duel(code) ->> 'seed' is null, 'a new duel waits, sealed') from duel;
select guide_duel_join(code) from duel;
select t.ok(guide_duel(code) ->> 'status' = 'waiting', 'the host cannot play themselves') from duel;
select t.act(3);
select t.ok(guide_duel_join(lower(code)) ->> 'status' = 'starting', 'a friend joins') from duel;
select t.ok(guide_duel(code) ->> 'seed' is null and guide_duel(code) ->> 'challenges' is null, 'still sealed during the countdown') from duel;
select t.throws(format('select guide_duel_submit(%L, ''first-steps'', ''x'')', code), 'not running', 'no early submissions') from duel;
select t.act(4);
select t.throws(format('select guide_duel_join(%L)', code), 'already has two', 'no third player') from duel;
reset role; update guide.duels set starts_at = now() - interval '1 second'; set role authenticated;
select t.ok(guide_duel(code) ->> 'seed' is null and guide_duel(code) ->> 'status' = 'running', 'a spectator sees the score, not the seed') from duel;
select t.throws(format('select guide_duel_submit(%L, ''first-steps'', ''x'')', code), 'not in this duel', 'a spectator cannot submit') from duel;
select t.act(3);
select t.ok(length(guide_duel(code) ->> 'seed') = 32 and jsonb_array_length(guide_duel(code) -> 'challenges') = 3, 'players get the boxes at the start') from duel;
reset role;
create temp table df as select c.id, c.tier, guide.flag_for(d.seed, c.id) as flag from guide.duels d, guide.challenges c where c.id = any (d.challenges);
select t.ok((select count(distinct tier) from df) = 3, 'one easy, one medium, one hard');
grant select on df to authenticated;
set role authenticated;
select t.ok((guide_duel_submit(code, df.id, df.flag) ->> 'correct')::boolean, 'a duel solve counts') from duel, df where tier = 1;
select t.act(1);
select guide_duel_submit(code, df.id, df.flag) from duel, df where tier = 1;
select t.ok(guide_duel(code) ->> 'status' = 'running' and guide_duel(code) ->> 'winner' is null, 'no winner while it runs') from duel;
select guide_duel_submit(code, df.id, df.flag) from duel, df where tier > 1;
select t.ok(guide_duel(code) ->> 'status' = 'over' and guide_duel(code) ->> 'winner' = 'host', 'solving all three ends it') from duel;
reset role; set role anon; select t.act(0);
select t.ok(guide_duel(code) -> 'host' ->> 'handle' = 'user1', 'the result can be opened from a link') from duel;

-- Leaving
reset role; set role authenticated;
select t.act(1); select guide_delete_me();
reset role;
select t.ok(not exists (select 1 from guide.profiles where handle = 'user1') and not exists (select 1 from guide.solves s left join guide.profiles p using (user_id) where p.user_id is null)
  and (select count(*) from auth.users) = 6, 'deleting my data removes it and leaves the sign-in account');

\ir uninstall.sql
select t.ok(not exists (select 1 from pg_proc where proname like 'guide\_%' and pronamespace = 'public'::regnamespace) and to_regnamespace('guide') is null, 'uninstall leaves nothing');
