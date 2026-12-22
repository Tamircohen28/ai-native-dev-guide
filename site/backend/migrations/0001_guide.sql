-- Backend for the book site: reel likes, comments, CTF scores and head-to-head duels.
--
-- It shares a Supabase project with an unrelated app, so it is built to stay out of the way:
--   * every table lives in the private schema "guide", which the API does not expose;
--   * the browser can only call the public.guide_* functions below, each SECURITY DEFINER with
--     an empty search_path and an explicit grant;
--   * nothing here alters an object it did not create.
-- To remove it all: site/backend/uninstall.sql.

create schema guide;
revoke all on schema guide from public;

-- --- Tables -------------------------------------------------------------------------

create table guide.admins (
  github_id text primary key
);

create table guide.profiles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  github_id  text not null,
  handle     text not null,
  avatar_url text,
  -- Every player gets different flags, derived from this seed.
  seed       text not null default replace(gen_random_uuid()::text, '-', ''),
  banned     boolean not null default false,
  created_at timestamptz not null default now()
);

create table guide.reel_likes (
  user_id    uuid not null references guide.profiles on delete cascade,
  chapter    smallint not null check (chapter between 1 and 99),
  created_at timestamptz not null default now(),
  primary key (chapter, user_id)
);
create index on guide.reel_likes (user_id);

create table guide.comments (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references guide.profiles on delete cascade,
  chapter    smallint not null check (chapter between 1 and 99),
  parent_id  bigint references guide.comments on delete cascade,
  body       text not null check (char_length(body) between 1 and 500),
  hidden     boolean not null default false,
  created_at timestamptz not null default now()
);
create index on guide.comments (chapter, id desc);
create index on guide.comments (parent_id);
create index on guide.comments (user_id, created_at desc);

create table guide.comment_likes (
  comment_id bigint not null references guide.comments on delete cascade,
  user_id    uuid not null references guide.profiles on delete cascade,
  primary key (comment_id, user_id)
);
create index on guide.comment_likes (user_id);

create table guide.comment_reports (
  comment_id bigint not null references guide.comments on delete cascade,
  user_id    uuid not null references guide.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);
create index on guide.comment_reports (user_id);

create table guide.challenges (
  id     text primary key,
  points integer not null check (points > 0),
  -- 1 easy, 2 medium, 3 hard: a duel draws one of each.
  tier   smallint not null check (tier between 1 and 3)
);

create table guide.solves (
  user_id   uuid not null references guide.profiles on delete cascade,
  challenge text not null references guide.challenges,
  points    integer not null,
  hints     smallint not null default 0,
  solved_at timestamptz not null default now(),
  primary key (user_id, challenge)
);

create table guide.attempts (
  user_id uuid not null references guide.profiles on delete cascade,
  at      timestamptz not null default now()
);
create index on guide.attempts (user_id, at desc);

create table guide.duels (
  id         bigint generated always as identity primary key,
  code       text not null unique,
  seed       text not null default replace(gen_random_uuid()::text, '-', ''),
  host       uuid not null references guide.profiles on delete cascade,
  guest      uuid references guide.profiles on delete cascade,
  challenges text[] not null,
  created_at timestamptz not null default now(),
  starts_at  timestamptz,
  ends_at    timestamptz,
  check (host <> guest)
);
create index on guide.duels (host, created_at desc);
create index on guide.duels (guest);

create table guide.duel_solves (
  duel_id   bigint not null references guide.duels on delete cascade,
  user_id   uuid not null references guide.profiles on delete cascade,
  challenge text not null references guide.challenges,
  points    integer not null,
  solved_at timestamptz not null default now(),
  primary key (duel_id, user_id, challenge)
);
create index on guide.duel_solves (user_id);

-- Belt and braces: even if the schema is exposed one day, no row is readable without a policy.
do $$
declare t text;
begin
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'guide' loop
    execute format('alter table guide.%I enable row level security', t);
    execute format('revoke all on guide.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- Keep in step with site/js/ctf/challenges.js: scripts/site/test.mjs compares the two.
insert into guide.challenges (id, points, tier) values
  ('first-steps',       50, 1),
  ('needle-in-the-log', 50, 1),
  ('memory-lane',      100, 1),
  ('locked-script',    100, 1),
  ('cost-leak',        150, 2),
  ('toothless-hook',   150, 2),
  ('git-remembers',    200, 2),
  ('hidden-orders',    200, 2),
  ('skill-issue',      250, 2),
  ('split-context',    250, 3),
  ('path-to-root',     400, 3),
  ('agent-heist',      500, 3);

-- --- Internal helpers (not callable from the API) -------------------------------------

-- The same derivation as flagFor() in site/js/ctf/challenges.js.
create function guide.flag_for(p_seed text, p_challenge text) returns text
language sql immutable set search_path = '' as $$
  select 'FLAG{' || p_challenge || '-'
    || left(encode(sha256(convert_to(p_seed || ':' || p_challenge, 'UTF8')), 'hex'), 12) || '}'
$$;

-- The caller's profile, created on first use. Name and avatar come from the GitHub identity:
-- auth.users.raw_user_meta_data can be edited by its owner, so it could be used to impersonate.
create function guide.me() returns guide.profiles
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  gh  record;
  p   guide.profiles;
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select * into p from guide.profiles where user_id = uid;
  if not found then
    select i.provider_id, i.identity_data ->> 'user_name' as handle, i.identity_data ->> 'avatar_url' as avatar
      into gh from auth.identities i where i.user_id = uid and i.provider = 'github' limit 1;
    if gh.handle is null then
      raise exception 'Sign in with GitHub to take part.' using errcode = '28000';
    end if;
    insert into guide.profiles (user_id, github_id, handle, avatar_url)
      values (uid, gh.provider_id, left(gh.handle, 60),
              case when gh.avatar like 'https://avatars.githubusercontent.com/%' then left(gh.avatar, 300) end)
      on conflict (user_id) do nothing;
    select * into p from guide.profiles where user_id = uid;
  end if;
  if p.banned then
    raise exception 'This account can no longer take part.' using errcode = '42501';
  end if;
  return p;
end $$;

create function guide.is_admin(p guide.profiles) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from guide.admins a where a.github_id = p.github_id)
$$;

-- One attempt per call, at most 20 a minute, so flags cannot be guessed by brute force.
create function guide.count_attempt(uid uuid) returns void
language plpgsql set search_path = '' as $$
begin
  -- Serialise per user, so parallel requests cannot slip past the count.
  perform pg_advisory_xact_lock(hashtextextended('guide:' || uid::text, 0));
  delete from guide.attempts where user_id = uid and at < now() - interval '1 minute';
  if (select count(*) from guide.attempts where user_id = uid) >= 20 then
    raise exception 'Too many attempts. Wait a minute.' using errcode = 'P0001';
  end if;
  insert into guide.attempts (user_id) values (uid);
end $$;

create function guide.duel_json(d guide.duels, uid uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  playing boolean := uid is not null and (uid = d.host or uid = d.guest);
  started boolean := d.starts_at is not null and now() >= d.starts_at;
  over    boolean;
  h jsonb; g jsonb;
  status text;
begin
  select jsonb_build_object('handle', p.handle, 'avatar', p.avatar_url, 'me', coalesce(p.user_id = uid, false),
      'points', coalesce(sum(s.points), 0), 'solved', coalesce(jsonb_agg(s.challenge) filter (where s.challenge is not null), '[]'),
      'last', max(s.solved_at))
    into h from guide.profiles p left join guide.duel_solves s on s.user_id = p.user_id and s.duel_id = d.id
    where p.user_id = d.host group by p.user_id;
  select jsonb_build_object('handle', p.handle, 'avatar', p.avatar_url, 'me', coalesce(p.user_id = uid, false),
      'points', coalesce(sum(s.points), 0), 'solved', coalesce(jsonb_agg(s.challenge) filter (where s.challenge is not null), '[]'),
      'last', max(s.solved_at))
    into g from guide.profiles p left join guide.duel_solves s on s.user_id = p.user_id and s.duel_id = d.id
    where p.user_id = d.guest group by p.user_id;
  -- Over when time is up or either player has solved everything.
  over := started and (now() >= d.ends_at
    or jsonb_array_length(h -> 'solved') = cardinality(d.challenges)
    or jsonb_array_length(g -> 'solved') = cardinality(d.challenges));
  status := case
    when over then 'over'
    when started then 'running'
    when d.guest is not null then 'starting'
    when d.created_at < now() - interval '24 hours' then 'expired'
    else 'waiting' end;
  return jsonb_build_object('code', d.code, 'status', status, 'playing', playing, 'host', h, 'guest', g,
    'starts_at', d.starts_at, 'ends_at', d.ends_at, 'now', now(),
    -- The boxes stay sealed until the start, so neither player gets a head start.
    'seed', case when playing and started then d.seed end,
    'challenges', case when started then to_jsonb(d.challenges) end,
    'winner', case when over then guide.duel_winner(h, g) end);
end $$;

-- More points wins; on equal points, whoever got there first.
create function guide.duel_winner(h jsonb, g jsonb) returns text
language sql immutable set search_path = '' as $$
  select case
    when (h ->> 'points')::int > (g ->> 'points')::int then 'host'
    when (h ->> 'points')::int < (g ->> 'points')::int then 'guest'
    when (h ->> 'points')::int = 0 then 'draw'
    when (h ->> 'last')::timestamptz < (g ->> 'last')::timestamptz then 'host'
    when (h ->> 'last')::timestamptz > (g ->> 'last')::timestamptz then 'guest'
    else 'draw' end
$$;

-- --- API: account ---------------------------------------------------------------------

create function public.guide_me() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p guide.profiles := guide.me();
begin
  return jsonb_build_object('handle', p.handle, 'avatar', p.avatar_url, 'seed', p.seed, 'admin', guide.is_admin(p),
    'solves', coalesce((select jsonb_object_agg(s.challenge, jsonb_build_object('points', s.points, 'hints', s.hints, 'at', s.solved_at))
      from guide.solves s where s.user_id = p.user_id), '{}'));
end $$;

-- Deletes everything this site stores about the caller. The sign-in account itself stays: it
-- may also belong to the other app on this project.
create function public.guide_delete_me() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  -- A banned account keeps its row, or deleting it would lift the ban.
  delete from guide.profiles where user_id = auth.uid() and not banned;
end $$;

-- --- API: reels -----------------------------------------------------------------------

create function public.guide_reels() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(c.chapter, jsonb_build_object('likes', c.likes, 'comments', c.comments, 'liked', c.liked)), '{}')
  from (
    select chapter, sum(l)::int as likes, sum(m)::int as comments, bool_or(mine) as liked from (
      select chapter, 1 as l, 0 as m, coalesce(user_id = auth.uid(), false) as mine from guide.reel_likes
      union all
      select k.chapter, 0, 1, false from guide.comments k left join guide.comments parent on parent.id = k.parent_id
        where not k.hidden and not coalesce(parent.hidden, false)
    ) x group by chapter
  ) c
$$;

create function public.guide_like_reel(p_chapter int, p_on boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare p guide.profiles := guide.me();
begin
  if p_on then
    insert into guide.reel_likes (user_id, chapter) values (p.user_id, p_chapter) on conflict do nothing;
  else
    delete from guide.reel_likes where user_id = p.user_id and chapter = p_chapter;
  end if;
  return (select count(*) from guide.reel_likes where chapter = p_chapter);
end $$;

create function guide.comment_json(c guide.comments, uid uuid, admin boolean) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'parent', c.parent_id, 'body', c.body, 'at', c.created_at,
    'handle', p.handle, 'avatar', p.avatar_url,
    'mine', coalesce(c.user_id = uid, false),
    'can_delete', admin or coalesce(c.user_id = uid, false),
    'likes', (select count(*) from guide.comment_likes l where l.comment_id = c.id),
    'liked', exists (select 1 from guide.comment_likes l where l.comment_id = c.id and l.user_id = uid))
  from guide.profiles p where p.user_id = c.user_id
$$;

-- A page of threads, newest first. p_before is the id of the last thread already shown.
create function public.guide_comments(p_chapter int, p_before bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  admin boolean := coalesce((select guide.is_admin(p) from guide.profiles p where p.user_id = uid), false);
begin
  return coalesce((
    select jsonb_agg(guide.comment_json(c, uid, admin) || jsonb_build_object('replies', coalesce((
        select jsonb_agg(guide.comment_json(r, uid, admin) order by r.id)
        from (select * from guide.comments x where x.parent_id = c.id and not x.hidden order by x.id limit 100) r), '[]'))
      order by c.id desc)
    from (select * from guide.comments t
          where t.chapter = p_chapter and t.parent_id is null and not t.hidden and (p_before is null or t.id < p_before)
          order by t.id desc limit 30) c), '[]');
end $$;

create function public.guide_comment(p_chapter int, p_body text, p_parent bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p guide.profiles := guide.me();
  body text := btrim(regexp_replace(coalesce(p_body, ''), '[\x01-\x09\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]', '', 'g'), E' \n');
  parent guide.comments;
  c guide.comments;
begin
  if char_length(body) not between 1 and 500 then
    raise exception 'A comment is 1 to 500 characters.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('guide:' || p.user_id::text, 0));
  if (select count(*) from guide.comments where user_id = p.user_id and created_at > now() - interval '1 minute') >= 5
     or (select count(*) from guide.comments where user_id = p.user_id and created_at > now() - interval '1 day') >= 100 then
    raise exception 'You are commenting very fast. Try again later.';
  end if;
  if p_parent is not null then
    select * into parent from guide.comments where id = p_parent and not hidden;
    if not found or parent.chapter <> p_chapter then raise exception 'That comment is gone.'; end if;
  end if;
  insert into guide.comments (user_id, chapter, parent_id, body)
    -- One level of nesting: a reply to a reply joins the same thread.
    values (p.user_id, p_chapter, coalesce(parent.parent_id, parent.id), body) returning * into c;
  return guide.comment_json(c, p.user_id, guide.is_admin(p)) || '{"replies": []}';
end $$;

create function public.guide_like_comment(p_id bigint, p_on boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare p guide.profiles := guide.me();
begin
  if p_on then
    insert into guide.comment_likes (comment_id, user_id)
      select id, p.user_id from guide.comments where id = p_id and not hidden on conflict do nothing;
  else
    delete from guide.comment_likes where comment_id = p_id and user_id = p.user_id;
  end if;
  return (select count(*) from guide.comment_likes where comment_id = p_id);
end $$;

create function public.guide_delete_comment(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p guide.profiles := guide.me();
begin
  delete from guide.comments where id = p_id and (user_id = p.user_id or guide.is_admin(p));
end $$;

-- Three different people hide a comment until the owner looks at it (see docs).
create function public.guide_report_comment(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p guide.profiles := guide.me();
begin
  insert into guide.comment_reports (comment_id, user_id)
    select id, p.user_id from guide.comments where id = p_id and user_id <> p.user_id on conflict do nothing;
  update guide.comments set hidden = true
    where id = p_id and (select count(*) from guide.comment_reports where comment_id = p_id) >= 3;
end $$;

-- --- API: CTF -------------------------------------------------------------------------

create function public.guide_submit(p_challenge text, p_flag text, p_hints int default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p guide.profiles := guide.me();
  c guide.challenges;
  h int := greatest(0, least(2, coalesce(p_hints, 0)));
  pts int;
begin
  perform guide.count_attempt(p.user_id);
  select * into c from guide.challenges where id = p_challenge;
  if not found then raise exception 'No such challenge.'; end if;
  if btrim(p_flag) is distinct from guide.flag_for(p.seed, c.id) then
    return '{"correct": false}';
  end if;
  -- Each hint costs a fifth of the points. The first solve is the one that counts.
  insert into guide.solves (user_id, challenge, points, hints)
    values (p.user_id, c.id, c.points * (5 - h) / 5, h) on conflict do nothing;
  select points into pts from guide.solves where user_id = p.user_id and challenge = c.id;
  return jsonb_build_object('correct', true, 'points', pts);
end $$;

create function public.guide_leaderboard() returns jsonb
language sql stable security definer set search_path = '' as $$
  with totals as (
    select s.user_id, sum(s.points)::int as points, count(*)::int as solved, max(s.solved_at) as last
    from guide.solves s join guide.profiles p using (user_id) where not p.banned group by s.user_id
  ), ranked as (
    select *, row_number() over (order by points desc, last) as rank from totals
  )
  select coalesce(jsonb_agg(jsonb_build_object('rank', r.rank, 'handle', p.handle, 'avatar', p.avatar_url,
      'points', r.points, 'solved', r.solved, 'me', coalesce(r.user_id = auth.uid(), false)) order by r.rank), '[]')
  from ranked r join guide.profiles p using (user_id)
  where r.rank <= 50 or r.user_id = auth.uid()
$$;

create function public.guide_duel_create() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p guide.profiles := guide.me();
  d guide.duels;
begin
  perform pg_advisory_xact_lock(hashtextextended('guide:' || p.user_id::text, 0));
  if (select count(*) from guide.duels where host = p.user_id and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'That is a lot of duels. Try again later.';
  end if;
  insert into guide.duels (code, host, challenges)
    values (upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), p.user_id,
      array(select (select c.id from guide.challenges c where c.tier = t order by random() limit 1) from generate_series(1, 3) t))
    returning * into d;
  return guide.duel_json(d, p.user_id);
end $$;

create function public.guide_duel(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d guide.duels;
begin
  select * into d from guide.duels where code = upper(btrim(p_code));
  if not found then raise exception 'No duel with that code.'; end if;
  return guide.duel_json(d, auth.uid());
end $$;

create function public.guide_duel_join(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p guide.profiles := guide.me();
  d guide.duels;
begin
  select * into d from guide.duels where code = upper(btrim(p_code)) for update;
  if not found then raise exception 'No duel with that code.'; end if;
  if p.user_id = d.host or p.user_id = d.guest then return guide.duel_json(d, p.user_id); end if;
  if d.guest is not null then raise exception 'This duel already has two players.'; end if;
  if d.created_at < now() - interval '24 hours' then raise exception 'This challenge has expired.'; end if;
  update guide.duels set guest = p.user_id, starts_at = now() + interval '10 seconds', ends_at = now() + interval '20 minutes 10 seconds'
    where id = d.id returning * into d;
  return guide.duel_json(d, p.user_id);
end $$;

create function public.guide_duel_submit(p_code text, p_challenge text, p_flag text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p guide.profiles := guide.me();
  d guide.duels;
begin
  perform guide.count_attempt(p.user_id);
  select * into d from guide.duels where code = upper(btrim(p_code)) for update;
  if not found or p.user_id not in (d.host, coalesce(d.guest, d.host)) then raise exception 'You are not in this duel.'; end if;
  if guide.duel_json(d, p.user_id) ->> 'status' <> 'running' then raise exception 'This duel is not running.'; end if;
  if not p_challenge = any (d.challenges) then raise exception 'That challenge is not in this duel.'; end if;
  if btrim(p_flag) is distinct from guide.flag_for(d.seed, p_challenge) then
    return '{"correct": false}';
  end if;
  insert into guide.duel_solves (duel_id, user_id, challenge, points)
    select d.id, p.user_id, c.id, c.points from guide.challenges c where c.id = p_challenge on conflict do nothing;
  return jsonb_build_object('correct', true, 'duel', guide.duel_json(d, p.user_id));
end $$;

-- --- Grants ---------------------------------------------------------------------------
-- New functions in public are executable by everyone by default: take that back, then grant
-- reading to visitors and the rest to signed-in users.

do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_catalog.pg_proc
           where pronamespace = 'guide'::regnamespace
              or (pronamespace = 'public'::regnamespace and proname like 'guide\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select oid::regprocedure from pg_catalog.pg_proc
           where pronamespace = 'public'::regnamespace and proname like 'guide\_%' loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function public.guide_reels(), public.guide_comments(int, bigint),
  public.guide_leaderboard(), public.guide_duel(text) to anon;
