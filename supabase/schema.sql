-- F1 Paddock — слой паддока: paddock_profiles и paddock_predictions.
--
-- Зачем файл: слой паддока — единственная часть приложения, которая раньше
-- писалась анонимно (публичный anon-ключ, строки по @username). Любой
-- посетитель сайта мог переписать чужую строку. Теперь запись привязана к
-- авторизованному пользователю: в таблицах есть user_id, клиент шлёт его
-- вместе со строкой, а политики RLS проверяют auth.uid() на сервере.
--
-- Как применить: SQL Editor в Supabase → выполнить файл целиком.
-- Основные таблицы аккаунта (profiles, user_status, user_prefs, predictions,
-- race_session_marks, friends) описаны в ARCHITECTURE.md §6.6 — их RLS
-- настраивается отдельно, здесь они не дублируются.

-- ---------------------------------------------------------------- таблицы --

create table if not exists public.paddock_profiles (
  username text primary key,
  -- Владелец строки: по умолчанию берётся из сессии (auth.uid()),
  -- поэтому подделать его в запросе нельзя.
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  display_name text,
  status text not null default 'recording' check (status in ('live', 'recording', 'watched')),
  updated_at timestamptz not null default now()
);

create table if not exists public.paddock_predictions (
  username text not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  "round" text not null,
  p1 text not null,
  p2 text not null,
  p3 text not null,
  updated_at timestamptz not null default now(),
  primary key (username, "round")
);

create index if not exists paddock_predictions_round_idx
  on public.paddock_predictions ("round");

-- ------------------------------------------------------------------- RLS --

alter table public.paddock_profiles enable row level security;
alter table public.paddock_predictions enable row level security;

-- Чтение паддока общее для всех: это витрина, а не личные данные.
drop policy if exists paddock_profiles_read on public.paddock_profiles;
create policy paddock_profiles_read on public.paddock_profiles
  for select to anon, authenticated using (true);

-- Запись — только от авторизованного владельца строки.
drop policy if exists paddock_profiles_insert on public.paddock_profiles;
create policy paddock_profiles_insert on public.paddock_profiles
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists paddock_profiles_update on public.paddock_profiles;
create policy paddock_profiles_update on public.paddock_profiles
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists paddock_profiles_delete on public.paddock_profiles;
create policy paddock_profiles_delete on public.paddock_profiles
  for delete to authenticated using (auth.uid() = user_id);

drop policy if exists paddock_predictions_read on public.paddock_predictions;
create policy paddock_predictions_read on public.paddock_predictions
  for select to anon, authenticated using (true);

drop policy if exists paddock_predictions_insert on public.paddock_predictions;
create policy paddock_predictions_insert on public.paddock_predictions
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists paddock_predictions_update on public.paddock_predictions;
create policy paddock_predictions_update on public.paddock_predictions
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists paddock_predictions_delete on public.paddock_predictions;
create policy paddock_predictions_delete on public.paddock_predictions
  for delete to authenticated using (auth.uid() = user_id);

-- --------------------------------------------------------------- доступ --

grant select on public.paddock_profiles to anon, authenticated;
grant select on public.paddock_predictions to anon, authenticated;
grant insert, update, delete on public.paddock_profiles to authenticated;
grant insert, update, delete on public.paddock_predictions to authenticated;

-- --------------------------------------------------------- миграция БД ----
--
-- Если paddock_profiles / paddock_predictions уже созданы вручную (без
-- user_id), выполните эти команды по порядку — они добавляют владельца и
-- переносят существующие строки по совпадению @ника с public.profiles:
--
--   alter table public.paddock_profiles
--     add column if not exists user_id uuid references auth.users (id) on delete cascade;
--   alter table public.paddock_predictions
--     add column if not exists user_id uuid references auth.users (id) on delete cascade;
--
--   update public.paddock_profiles p
--      set user_id = pr.id
--     from public.profiles pr
--    where pr.telegram_handle = p.username and p.user_id is null;
--
--   update public.paddock_predictions p
--      set user_id = pr.id
--     from public.profiles pr
--    where pr.telegram_handle = p.username and p.user_id is null;
--
--   alter table public.paddock_profiles alter column user_id set not null;
--   alter table public.paddock_predictions alter column user_id set not null;
--
-- Строки, для которых владелец не нашёлся, удаляются вручную: публиковать
-- status и прогноз без аккаунта больше нельзя.
