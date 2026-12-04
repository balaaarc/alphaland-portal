-- Phase 3: member Android app. The app signs in exactly like the member web page and uses the same
-- tables and functions; the only new thing is that a phone can register for push through Firebase.

alter table public.push_subscriptions
  add column kind text not null default 'web' check (kind in ('web', 'fcm')),
  alter column keys drop not null;

alter table public.push_subscriptions
  add constraint push_subscriptions_web_keys check (kind <> 'web' or keys is not null);

comment on column public.push_subscriptions.kind is 'web = browser push (endpoint + keys); fcm = Android app (endpoint holds the Firebase token)';
