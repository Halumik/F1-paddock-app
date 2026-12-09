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

-- ------------------------------------------------- колонка round в текст ---
--
-- Схема выше хранит "round" как идентификатор этапа ('2026-<slug>') — именно
-- его пишет приложение (race.id). Таблица, созданная вручную до этого, часто
-- имела числовую колонку round с номером этапа. Тогда каждый запрос к
-- paddock_predictions падал с ошибкой Postgres:
--
--   invalid input syntax for type integer: "2026-united-arab-emirates"
--
-- и паддок оставался без прогнозов друзей. Миграция переводит колонку в
-- text и переписывает старые номера этапов в идентификаторы.
--
-- Миграция идемпотентна: её можно выполнить на уже исправленной базе.

-- 1. Ограничения, завязанные на колонку round, снимаем: тип колонки
--    меняется, а PostgreSQL не умеет перестраивать ограничения на лету.
--    Ищем их по зависимости от колонки, а не по имени и не по contype:
--    у таблиц, созданных вручную, ограничение обычно называется
--    paddock_predictions_username_round_key (UNIQUE), а не _pkey (PRIMARY KEY),
--    и по contype = 'p' оно не находилось — тогда следующий шаг падал с
--    «cannot drop index ... because constraint ... requires it».
do $$
declare
  con record;
begin
  for con in
    select c.conname as name
      from pg_constraint c
      join unnest(c.conkey) as k(attnum) on true
      join pg_attribute a
        on a.attrelid = c.conrelid and a.attnum = k.attnum
     where c.conrelid = 'public.paddock_predictions'::regclass
       and a.attname = 'round'
  loop
    execute format('alter table public.paddock_predictions drop constraint %I',
                   con.name);
  end loop;
end
$$;

-- 2. Индексы на колонке round снимаем: у числовой колонки свой класс
--    операторов (integer_ops), для текста он не существует.
do $$
declare
  idx record;
begin
  for idx in
    select indexname
      from pg_indexes
     where schemaname = 'public'
       and tablename = 'paddock_predictions'
       and indexdef ~ '(^|[^_a-zA-Z])"?(round)"?([^_a-zA-Z]|$)'
  loop
    execute format('drop index if exists public.%I', idx.indexname);
  end loop;
end
$$;

-- 3. Колонка становится текстовой: приложение пишет идентификатор этапа.
--    Значение по умолчанию снимаем заранее: числовой default (например 0)
--    PostgreSQL не смог бы перенести в text без явного приведения.
alter table public.paddock_predictions
  alter column "round" drop default;

alter table public.paddock_predictions
  alter column "round" type text using ("round"::text);

-- 4. Прежние номера этапов (1–23) → идентификаторы этапов сезона 2026.
update public.paddock_predictions p
   set "round" = m.id
  from (values
    (1, '2026-australia'),
    (2, '2026-china'),
    (3, '2026-japan'),
    (4, '2026-miami'),
    (5, '2026-canada'),
    (6, '2026-monaco'),
    (7, '2026-barcelona-catalunya'),
    (8, '2026-austria'),
    (9, '2026-great-britain'),
    (10, '2026-belgium'),
    (11, '2026-hungary'),
    (12, '2026-netherlands'),
    (13, '2026-italy'),
    (14, '2026-spain'),
    (15, '2026-azerbaijan'),
    (16, '2026-bahrain'),
    (17, '2026-singapore'),
    (18, '2026-united-states'),
    (19, '2026-mexico'),
    (20, '2026-brazil'),
    (21, '2026-las-vegas'),
    (22, '2026-qatar'),
    (23, '2026-united-arab-emirates')
  ) as m(num, id)
 where p."round" = m.num::text;

-- 5. Строки без ника или этапа приложению не нужны, а первичному ключу они
--    мешают: удаляем их и ужестояем колонки.
delete from public.paddock_predictions
 where username is null or "round" is null;

alter table public.paddock_predictions
  alter column username set not null;

alter table public.paddock_predictions
  alter column "round" set not null;

-- 6. Ключ и индекс возвращаем на месте.
alter table public.paddock_predictions
  drop constraint if exists paddock_predictions_pkey;

alter table public.paddock_predictions
  add constraint paddock_predictions_pkey primary key (username, "round");

create index if not exists paddock_predictions_round_idx
  on public.paddock_predictions ("round");
