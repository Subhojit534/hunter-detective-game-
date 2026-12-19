-- Contradiction Hunter — Supabase PostgreSQL Schema with RLS
-- Safe to run in Supabase SQL Editor.

create extension if not exists "pgcrypto";

-- 1. User profiles
create table if not exists public.profiles (
    id text primary key,
    display_name text not null default 'Investigator',
    email text not null default '',
    avatar_url text,
    is_demo boolean not null default false,
    xp integer not null default 0,
    level integer not null default 1,
    rank_title text not null default 'Junior Sleuth',
    streak_count integer not null default 1,
    cases_completed integer not null default 0,
    study_completed integer not null default 0,
    accuracy_rate integer not null default 0,
    settings jsonb not null default '{"voice_mode":"auto","voice_rate":1.0,"sfx_enabled":true,"comfort_font":false,"reduced_motion":false}'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- 2. Cases (full payload + indexed summary fields)
create table if not exists public.cases (
    case_id text primary key,
    user_id text not null references public.profiles(id) on delete cascade,
    title text not null,
    subtitle text not null default '',
    difficulty text not null default 'Custom' check (difficulty in ('Beginner', 'Intermediate', 'Custom')),
    is_sample boolean not null default false,
    status text not null default 'queued' check (status in ('queued', 'processing', 'completed', 'error')),
    job_id text,
    created_at timestamptz not null default now(),
    case_payload jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
);

create index if not exists idx_cases_user_id on public.cases(user_id);

-- 3. Case documents
create table if not exists public.case_documents (
    id uuid primary key default gen_random_uuid(),
    case_id text not null references public.cases(case_id) on delete cascade,
    doc_id text not null,
    filename text not null,
    doc_type text not null,
    doc_kind text not null check (doc_kind in ('narrative', 'tabular', 'system_log', 'pdf_report', 'image_ocr')),
    title text not null,
    author text,
    character_role text,
    sha256 text not null,
    raw_text text not null,
    segments jsonb not null default '[]'::jsonb,
    parse_warnings jsonb not null default '[]'::jsonb,
    created_at timestamptz not null default now(),
    unique (case_id, doc_id)
);

-- 4. Extracted facts
create table if not exists public.extracted_facts (
    id uuid primary key default gen_random_uuid(),
    case_id text not null references public.cases(case_id) on delete cascade,
    fact_id text not null,
    doc_id text not null,
    filename text not null,
    segment_id text not null,
    source_ref text not null,
    exact_quote text not null,
    bucket_key text not null,
    entity_ids jsonb not null default '[]'::jsonb,
    event_type text not null,
    date_iso text,
    time_24h text,
    timestamp_iso text,
    location text,
    quantity double precision,
    unit text,
    sequence_before text,
    sequence_after text,
    certainty text not null default 'exact' check (certainty in ('exact', 'estimated')),
    created_at timestamptz not null default now(),
    unique (case_id, fact_id)
);

-- 5. Conflicts
create table if not exists public.conflicts (
    id uuid primary key default gen_random_uuid(),
    case_id text not null references public.cases(case_id) on delete cascade,
    conflict_id text not null,
    type text not null check (type in ('DATE_TIME', 'LOCATION', 'QUANTITY', 'SEQUENCE')),
    entity_label text not null,
    bucket_key text not null,
    summary text not null,
    delta text,
    confidence integer not null,
    confidence_label text not null check (confidence_label in ('High', 'Medium', 'Low')),
    disclaimer text not null default 'Potential discrepancy — requires human review, not proof of wrongdoing.',
    benign_explanations jsonb not null default '[]'::jsonb,
    source_a jsonb not null,
    source_b jsonb not null,
    verdict text not null default 'pending' check (verdict in ('pending', 'confirmed', 'dismissed')),
    reviewer_note text not null default '',
    reviewed_at timestamptz,
    created_at timestamptz not null default now(),
    unique (case_id, conflict_id)
);

-- 6. Mission steps
create table if not exists public.mission_steps (
    id uuid primary key default gen_random_uuid(),
    case_id text not null references public.cases(case_id) on delete cascade,
    step_order integer not null,
    node_type text not null check (node_type in ('briefing', 'clue', 'trap', 'verdict')),
    title text not null,
    subtitle text not null default '',
    prompt text not null,
    story_narration text not null default '',
    excerpts jsonb not null default '[]'::jsonb,
    options jsonb not null default '[]'::jsonb,
    linked_conflict_id text,
    xp_reward integer not null default 50,
    is_completed boolean not null default false,
    selected_option_id text,
    was_correct boolean,
    explanation text not null default '',
    unique (case_id, step_order)
);

-- 7. Study progress
create table if not exists public.study_progress (
    id uuid primary key default gen_random_uuid(),
    user_id text not null references public.profiles(id) on delete cascade,
    lesson_id text not null,
    completed boolean not null default false,
    best_score integer not null default 0,
    total_questions integer not null default 0,
    xp_earned integer not null default 0,
    completed_at timestamptz not null default now(),
    unique (user_id, lesson_id)
);

-- 8. User badges
create table if not exists public.user_badges (
    id uuid primary key default gen_random_uuid(),
    user_id text not null references public.profiles(id) on delete cascade,
    badge_code text not null,
    unlocked_at timestamptz not null default now(),
    unique (user_id, badge_code)
);

-- 9. Activity log
create table if not exists public.activity_log (
    id uuid primary key default gen_random_uuid(),
    user_id text not null references public.profiles(id) on delete cascade,
    action text not null,
    xp_delta integer not null default 0,
    created_at timestamptz not null default now()
);

-- Row Level Security
alter table public.profiles enable row level security;
alter table public.cases enable row level security;
alter table public.case_documents enable row level security;
alter table public.extracted_facts enable row level security;
alter table public.conflicts enable row level security;
alter table public.mission_steps enable row level security;
alter table public.study_progress enable row level security;
alter table public.user_badges enable row level security;
alter table public.activity_log enable row level security;

-- Policies for profiles
create policy "Users can view own profile" on public.profiles
    for select using (auth.uid()::text = id);
create policy "Users can insert own profile" on public.profiles
    for insert with check (auth.uid()::text = id);
create policy "Users can update own profile" on public.profiles
    for update using (auth.uid()::text = id);

-- Policies for cases (own cases or shared sample cases)
create policy "Users can view own or sample cases" on public.cases
    for select using (auth.uid()::text = user_id or is_sample = true);
create policy "Users can insert own cases" on public.cases
    for insert with check (auth.uid()::text = user_id);
create policy "Users can update own cases" on public.cases
    for update using (auth.uid()::text = user_id);
create policy "Users can delete own non-sample cases" on public.cases
    for delete using (auth.uid()::text = user_id and is_sample = false);

-- Policies for case child tables
create policy "Users can access own case_documents" on public.case_documents
    for all using (
        exists (
            select 1 from public.cases c
            where c.case_id = case_documents.case_id
              and (c.user_id = auth.uid()::text or c.is_sample = true)
        )
    );

create policy "Users can access own extracted_facts" on public.extracted_facts
    for all using (
        exists (
            select 1 from public.cases c
            where c.case_id = extracted_facts.case_id
              and (c.user_id = auth.uid()::text or c.is_sample = true)
        )
    );

create policy "Users can access own conflicts" on public.conflicts
    for all using (
        exists (
            select 1 from public.cases c
            where c.case_id = conflicts.case_id
              and (c.user_id = auth.uid()::text or c.is_sample = true)
        )
    );

create policy "Users can access own mission_steps" on public.mission_steps
    for all using (
        exists (
            select 1 from public.cases c
            where c.case_id = mission_steps.case_id
              and (c.user_id = auth.uid()::text or c.is_sample = true)
        )
    );

-- Policies for study, badges, activity
create policy "Users can manage own study_progress" on public.study_progress
    for all using (auth.uid()::text = user_id)
    with check (auth.uid()::text = user_id);

create policy "Users can manage own user_badges" on public.user_badges
    for all using (auth.uid()::text = user_id)
    with check (auth.uid()::text = user_id);

create policy "Users can manage own activity_log" on public.activity_log
    for all using (auth.uid()::text = user_id)
    with check (auth.uid()::text = user_id);
