create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) between 1 and 2048),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users manage their own push subscriptions" on public.push_subscriptions;
create policy "Users manage their own push subscriptions"
  on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

create table if not exists public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  caller_id uuid not null references auth.users (id) on delete cascade,
  callee_id uuid not null references auth.users (id) on delete cascade,
  call_type text not null check (call_type in ('voice', 'video')),
  status text not null default 'ringing'
    check (status in ('ringing', 'accepted', 'rejected', 'cancelled', 'missed', 'ended')),
  expires_at timestamptz not null default (now() + interval '45 seconds'),
  created_at timestamptz not null default now(),
  check (caller_id <> callee_id)
);

create index if not exists call_sessions_caller_created_idx
  on public.call_sessions (caller_id, created_at desc);
create index if not exists call_sessions_callee_created_idx
  on public.call_sessions (callee_id, created_at desc);

create table if not exists public.call_signals (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.call_sessions (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  signal_type text not null check (signal_type in ('offer', 'answer', 'ice', 'hangup')),
  payload jsonb not null default '{}'::jsonb
    check (octet_length(payload::text) <= 12000),
  created_at timestamptz not null default now()
);

create index if not exists call_signals_call_created_idx
  on public.call_signals (call_id, created_at);

create or replace function public.is_call_participant(target_call uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.call_sessions cs
    where cs.id = target_call
      and (cs.caller_id = auth.uid() or cs.callee_id = auth.uid())
  );
$$;

create or replace function public.validate_call_status_transition()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.status in ('rejected', 'cancelled', 'missed', 'ended') and new.status <> old.status then
    raise exception 'A completed call cannot be reopened';
  end if;
  if old.status = 'ringing' and new.status not in ('ringing', 'accepted', 'rejected', 'cancelled', 'missed') then
    raise exception 'Invalid call status transition';
  end if;
  if old.status = 'accepted' and new.status not in ('accepted', 'ended') then
    raise exception 'Invalid call status transition';
  end if;
  return new;
end;
$$;

create or replace function public.clear_finished_call_signals()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status <> new.status and new.status in ('rejected', 'cancelled', 'missed', 'ended') then
    delete from public.call_signals where call_id = new.id;
  end if;
  return new;
end;
$$;

alter table public.call_sessions enable row level security;
alter table public.call_signals enable row level security;

drop trigger if exists validate_call_status_transition on public.call_sessions;
create trigger validate_call_status_transition
  before update of status on public.call_sessions
  for each row execute function public.validate_call_status_transition();

drop trigger if exists clear_finished_call_signals on public.call_sessions;
create trigger clear_finished_call_signals
  after update of status on public.call_sessions
  for each row execute function public.clear_finished_call_signals();

drop policy if exists "Participants can view their calls" on public.call_sessions;
create policy "Participants can view their calls"
  on public.call_sessions for select to authenticated
  using (caller_id = auth.uid() or callee_id = auth.uid());

drop policy if exists "Conversation members can start direct calls" on public.call_sessions;
create policy "Conversation members can start direct calls"
  on public.call_sessions for insert to authenticated
  with check (
    caller_id = auth.uid()
    and callee_id <> auth.uid()
    and status = 'ringing'
    and expires_at > now()
    and expires_at <= now() + interval '60 seconds'
    and public.is_conversation_member(conversation_id)
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = call_sessions.conversation_id
        and cm.user_id = callee_id
    )
    and (
      select count(*)
      from public.conversation_members cm
      where cm.conversation_id = call_sessions.conversation_id
    ) = 2
  );

drop policy if exists "Participants can update their calls" on public.call_sessions;
create policy "Participants can update their calls"
  on public.call_sessions for update to authenticated
  using (caller_id = auth.uid() or callee_id = auth.uid())
  with check (caller_id = auth.uid() or callee_id = auth.uid());

drop policy if exists "Participants can view call signals" on public.call_signals;
create policy "Participants can view call signals"
  on public.call_signals for select to authenticated
  using (public.is_call_participant(call_id));

drop policy if exists "Participants can send call signals" on public.call_signals;
create policy "Participants can send call signals"
  on public.call_signals for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_call_participant(call_id)
    and exists (
      select 1 from public.call_sessions cs
      where cs.id = call_id
        and cs.status in ('ringing', 'accepted')
    )
  );

revoke all on public.call_sessions, public.call_signals from anon;
grant select, insert on public.call_sessions to authenticated;
grant update (status) on public.call_sessions to authenticated;
grant select, insert on public.call_signals to authenticated;
grant execute on function public.is_call_participant(uuid) to authenticated;
revoke all on function public.is_call_participant(uuid) from public, anon;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'call_sessions'
  ) then
    alter publication supabase_realtime add table public.call_sessions;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'call_signals'
  ) then
    alter publication supabase_realtime add table public.call_signals;
  end if;
end;
$$;
