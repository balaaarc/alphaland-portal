-- Phase 3: the member Android app registers its Firebase token and gets reminders by push.
\set QUIET on
\pset tuples_only on

create or replace function pg_temp.eq(p_label text, p_got anyelement, p_want anyelement) returns void
language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL %: got %, want %', p_label, p_got, p_want;
  end if;
  raise notice 'ok  %', p_label;
end $$;

create or replace function pg_temp.login(p_user uuid, p_aal text default 'aal1') returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, false)
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

begin;
insert into auth.users (id, email) values ('70000000-0000-4000-a000-000000000001', 'app.one@test.local'),
                                          ('70000000-0000-4000-a000-000000000002', 'app.two@test.local');
insert into public.members (id, name, phone, category, gender, email)
values ('71000000-0000-4000-a000-000000000001', 'App One', '9333333301', 'general', 'female', 'app.one@test.local'),
       ('71000000-0000-4000-a000-000000000002', 'App Two', '9333333302', 'general', 'male', 'app.two@test.local');

set local role authenticated;
select pg_temp.login('70000000-0000-4000-a000-000000000001');
select pg_temp.eq('app login claims its member', (public.claim_membership() ->> 'member_id')::uuid, '71000000-0000-4000-a000-000000000001'::uuid);
insert into public.push_subscriptions (member_id, kind, endpoint, keys, user_agent)
values ('71000000-0000-4000-a000-000000000001', 'fcm', 'fcm-token-one', null, 'Pixel 8');
select pg_temp.eq('app saves its Firebase token', (select count(*) from public.push_subscriptions where kind = 'fcm'), 1::bigint);
do $$ begin
  insert into public.push_subscriptions (member_id, kind, endpoint, keys) values ('71000000-0000-4000-a000-000000000001', 'web', 'https://push.example/x', null);
  raise exception 'FAIL web push without keys';
exception when check_violation then raise notice 'ok  browser push still needs its keys';
end $$;
do $$ begin
  insert into public.push_subscriptions (member_id, kind, endpoint) values ('71000000-0000-4000-a000-000000000002', 'fcm', 'not-mine');
  raise exception 'FAIL registered push for another member';
exception when insufficient_privilege then raise notice 'ok  a member cannot register push for someone else';
end $$;
select pg_temp.eq('member sees own config', (public.app_config() -> 'business' ->> 'name') is not null, true);

select pg_temp.login('70000000-0000-4000-a000-000000000002');
select pg_temp.eq('second app login claims its own member', (public.claim_membership() ->> 'linked')::boolean, true);
select pg_temp.eq('another member cannot see the token', (select count(*) from public.push_subscriptions), 0::bigint);
reset role;

select pg_temp.eq('reminders go by push to the app', app.queue_member_message('71000000-0000-4000-a000-000000000001', 'dues', 'test-dues-1', '{}'::jsonb), true);
select pg_temp.eq('queued on the push channel', (select channel from public.notifications where dedupe_key = 'test-dues-1'), 'push');
select pg_temp.eq('without the app, email is used', app.queue_member_message('71000000-0000-4000-a000-000000000002', 'dues', 'test-dues-2', '{}'::jsonb), true);
select pg_temp.eq('queued on email', (select channel from public.notifications where dedupe_key = 'test-dues-2'), 'email');

set local role authenticated;
select pg_temp.login('70000000-0000-4000-a000-000000000001');
delete from public.push_subscriptions where endpoint = 'fcm-token-one';
select pg_temp.eq('sign-out removes the token', (select count(*) from public.push_subscriptions), 0::bigint);
reset role;

rollback;
