-- UniStudy AI v3 — Schema PostgreSQL per Supabase con Row Level Security (RLS)
-- Esegui questo script nel SQL Editor del tuo progetto Supabase.

create table if not exists public.exams (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  code text,
  written_date text,
  oral_date text,
  target_grade text not null default '28',
  total_pages integer,
  color text not null default 'blue',
  cfu integer,
  curriculum text,
  knowledge_level text not null default 'intermedio',
  deadline_days integer,
  created_at bigint not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_exams_user_created
  on public.exams (user_id, created_at asc);

alter table public.exams enable row level security;

drop policy if exists "exams_select_own" on public.exams;
create policy "exams_select_own"
  on public.exams for select
  using (auth.uid() = user_id);

drop policy if exists "exams_insert_own" on public.exams;
create policy "exams_insert_own"
  on public.exams for insert
  with check (auth.uid() = user_id);

drop policy if exists "exams_update_own" on public.exams;
create policy "exams_update_own"
  on public.exams for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "exams_delete_own" on public.exams;
create policy "exams_delete_own"
  on public.exams for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------

create table if not exists public.units (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  exam_id text not null references public.exams(id) on delete cascade,
  title text not null,
  summary text not null default '',
  concepts jsonb not null default '[]'::jsonb,
  unit_order integer not null default 1,
  completed boolean not null default false,
  lesson_content jsonb,
  quiz_data jsonb not null default '[]'::jsonb,
  oral_data jsonb not null default '[]'::jsonb,
  oral_states jsonb not null default '{}'::jsonb,
  page_range text,
  page_count integer,
  difficulty_level text not null default 'intermedio',
  lesson_mode text not null default 'full',
  already_studied boolean not null default false,
  is_planned_only boolean not null default false,
  is_truncated boolean not null default false,
  document_id text,
  document_ids jsonb not null default '[]'::jsonb,
  selected_pages jsonb not null default '[]'::jsonb,
  selected_section_ids jsonb not null default '[]'::jsonb,
  errors_count integer not null default 0,
  created_at bigint not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_units_user_exam_order
  on public.units (user_id, exam_id, unit_order asc, created_at asc);

alter table public.units enable row level security;

drop policy if exists "units_select_own" on public.units;
create policy "units_select_own"
  on public.units for select
  using (auth.uid() = user_id);

drop policy if exists "units_insert_own" on public.units;
create policy "units_insert_own"
  on public.units for insert
  with check (auth.uid() = user_id);

drop policy if exists "units_update_own" on public.units;
create policy "units_update_own"
  on public.units for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "units_delete_own" on public.units;
create policy "units_delete_own"
  on public.units for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------

create table if not exists public.flashcards (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  unit_id text not null references public.units(id) on delete cascade,
  front text not null,
  back text not null,
  concept_id text not null default 'c_general',
  difficulty text,
  next_review bigint not null,
  review_count integer not null default 0,
  interval_days integer not null default 0,
  ease_factor double precision not null default 2.5,
  repetitions integer not null default 0,
  last_quality integer,
  created_at bigint not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_flashcards_user_unit
  on public.flashcards (user_id, unit_id, created_at asc);

alter table public.flashcards enable row level security;

drop policy if exists "flashcards_select_own" on public.flashcards;
create policy "flashcards_select_own"
  on public.flashcards for select
  using (auth.uid() = user_id);

drop policy if exists "flashcards_insert_own" on public.flashcards;
create policy "flashcards_insert_own"
  on public.flashcards for insert
  with check (auth.uid() = user_id);

drop policy if exists "flashcards_update_own" on public.flashcards;
create policy "flashcards_update_own"
  on public.flashcards for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "flashcards_delete_own" on public.flashcards;
create policy "flashcards_delete_own"
  on public.flashcards for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------

create table if not exists public.user_stats (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  student_name text not null default '',
  active_exam_id text,
  streak integer not null default 0,
  last_studied text,
  total_cards_reviewed integer not null default 0,
  total_quizzes_taken integer not null default 0,
  boss_sessions_completed integer not null default 0,
  total_oral_reviews integer not null default 0,
  focus_sessions_completed integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.user_stats enable row level security;

drop policy if exists "user_stats_select_own" on public.user_stats;
create policy "user_stats_select_own"
  on public.user_stats for select
  using (auth.uid() = user_id);

drop policy if exists "user_stats_insert_own" on public.user_stats;
create policy "user_stats_insert_own"
  on public.user_stats for insert
  with check (auth.uid() = user_id);

drop policy if exists "user_stats_update_own" on public.user_stats;
create policy "user_stats_update_own"
  on public.user_stats for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "user_stats_delete_own" on public.user_stats;
create policy "user_stats_delete_own"
  on public.user_stats for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------

create table if not exists public.quiz_history (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  unit_id text not null references public.units(id) on delete cascade,
  score integer not null,
  total_questions integer not null default 8,
  date bigint not null,
  weak_concepts jsonb not null default '[]'::jsonb
);

create index if not exists idx_quiz_history_user_unit
  on public.quiz_history (user_id, unit_id, date desc);

alter table public.quiz_history enable row level security;

drop policy if exists "quiz_history_select_own" on public.quiz_history;
create policy "quiz_history_select_own"
  on public.quiz_history for select
  using (auth.uid() = user_id);

drop policy if exists "quiz_history_insert_own" on public.quiz_history;
create policy "quiz_history_insert_own"
  on public.quiz_history for insert
  with check (auth.uid() = user_id);

drop policy if exists "quiz_history_update_own" on public.quiz_history;
create policy "quiz_history_update_own"
  on public.quiz_history for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "quiz_history_delete_own" on public.quiz_history;
create policy "quiz_history_delete_own"
  on public.quiz_history for delete
  using (auth.uid() = user_id);
