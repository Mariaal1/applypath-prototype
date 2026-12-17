-- 002 — normalised domain model.
-- Replaces the first flat tables (universities/programmes with text columns, and the derived
-- profiles/shortlist/essays/letters copies). Reference data is re-seeded by /api/admin.

drop table if exists profiles, shortlist, essays, letters cascade;
drop table if exists programmes, universities cascade;

-- =========================== REFERENCE DATA ===========================

create table countries (
  code        char(2) primary key,            -- ISO-like, 'UK' kept for the United Kingdom
  name        text not null,
  region      text not null default 'other'   -- europe | north_america | asia | oceania | other
);

create table universities (
  id            serial primary key,
  name          text not null,
  country_code  char(2) references countries(code),
  website       text,
  qs_rank       int,                           -- QS World University Rankings 2027
  ft_mif_rank   int,                           -- FT Masters in Finance 2026 (finance schools only)
  unique (name, country_code)
);
create index universities_name_idx on universities (lower(name));

create table subjects (
  code   text primary key,                     -- quant | finance | econ | data | computing | management | marketing | policy | other
  name   text not null
);

create table programmes (
  id              text primary key,            -- stable slug, e.g. 'imp-risk'; 'u-…' found by users; 'd-…' dataset
  university_id   int not null references universities(id) on delete cascade,
  title           text not null,
  subject_code    text references subjects(code),
  city            text,
  degree_type     text,                        -- MSc, MA, MFin…
  duration        text,
  language        text default 'English',
  tuition_eur_year numeric(10,0),              -- yearly tuition for non-EU students, EUR, when known
  tuition_note    text,
  official_url    text,
  intake          text,                        -- 'Fall 2027', 'Check intake'
  origin          text not null default 'curated' check (origin in ('curated','dataset','user')),
  verified_on     date,
  added_by        int references users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index programmes_univ_idx    on programmes (university_id);
create index programmes_subject_idx on programmes (subject_code);
create index programmes_title_idx   on programmes (lower(title));

-- What a programme asks for (one row per requirement type).
create table programme_requirements (
  programme_id  text not null references programmes(id) on delete cascade,
  kind          text not null check (kind in ('academic','gre_gmat','english','documents')),
  description   text not null,
  min_score     numeric(5,1),                  -- e.g. IELTS 7.0
  policy        text,                          -- gre_gmat: required | optional | alternative | waivable | unknown
  primary key (programme_id, kind)
);

create table programme_deadlines (
  id            serial primary key,
  programme_id  text not null references programmes(id) on delete cascade,
  deadline      date not null,
  label         text not null,
  unique (programme_id, deadline, label)
);

create table scholarships (
  id            text primary key,
  name          text not null,
  covers        text,
  full_funding  boolean not null default false,
  open_to_russia_residents boolean,
  notes         text,
  official_url  text
);
create table scholarship_countries (
  scholarship_id text references scholarships(id) on delete cascade,
  country_code   char(2) references countries(code),
  primary key (scholarship_id, country_code)
);

-- =========================== APPLICANT DATA ===========================

create table applicant_profiles (
  user_id          int primary key references users(id) on delete cascade,
  target_subject   text references subjects(code),
  target_details   text,
  entry_year       int,
  any_country      boolean not null default false,
  degree_title     text,
  degree_field     text,                       -- quant | econ | business | engineering | science | social | law | other
  gpa              numeric(6,2),
  gpa_scale        numeric(6,2),
  work_experience_years numeric(3,1),
  gre_gmat_plan    text,                       -- valid | plan | maybe | no
  english_status   text,                       -- valid | plan | waiver | none
  ranking_source   text,
  ranking_max      int,                        -- null = any level
  budget_eur_year  int,                        -- null = no limit, 0 = free only
  funding          text,
  lives_in_russia  boolean,
  career_goal      text,
  updated_at       timestamptz not null default now()
);

create table applicant_countries (
  user_id       int references users(id) on delete cascade,
  country_code  char(2) references countries(code),
  primary key (user_id, country_code)
);

create table test_scores (
  user_id   int references users(id) on delete cascade,
  test      text check (test in ('GRE','GMAT','IELTS','TOEFL')),
  score     text not null,
  primary key (user_id, test)
);

-- One row per programme a user is pursuing: this is the core of the "strategy".
create table applications (
  id            serial primary key,
  user_id       int not null references users(id) on delete cascade,
  programme_id  text not null references programmes(id) on delete cascade,
  status        text not null default 'shortlisted'
                check (status in ('shortlisted','preparing','submitted','interview','offer','rejected','withdrawn')),
  target_deadline date,
  deadline_is_official boolean,
  priority      int,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, programme_id)
);
create index applications_user_idx on applications (user_id);

create table application_tasks (
  id              serial primary key,
  application_id  int not null references applications(id) on delete cascade,
  task_key        text not null,
  done            boolean not null default false,
  unique (application_id, task_key)
);

create table application_documents (
  id              serial primary key,
  application_id  int not null references applications(id) on delete cascade,
  item            text not null,               -- cv | sop | transcripts | refs | english | gre | passport | …
  status          text not null default 'todo' check (status in ('todo','in_progress','ready')),
  file_name       text,
  unique (application_id, item)
);

create table essays (
  id              serial primary key,
  application_id  int not null references applications(id) on delete cascade,
  kind            text not null check (kind in ('sop','motivation','notes')),
  current_text    text,
  word_count      int,
  angle           text,                        -- AI's one-line summary of the main line
  updated_at      timestamptz not null default now(),
  unique (application_id, kind)
);

create table essay_interview_answers (
  id        serial primary key,
  essay_id  int not null references essays(id) on delete cascade,
  position  int not null,
  question  text not null,
  answer    text
);

create table letter_threads (
  id               serial primary key,
  application_id   int not null references applications(id) on delete cascade,
  admissions_email text,
  unique (application_id)
);

create table letter_messages (
  id          serial primary key,
  thread_id   int not null references letter_threads(id) on delete cascade,
  direction   text not null check (direction in ('outgoing','incoming')),
  status      text,                            -- outgoing: draft | sent
  sent_on     date,
  subject     text,
  body        text not null,
  ai_summary  text
);

create table letter_todos (
  id         serial primary key,
  thread_id  int not null references letter_threads(id) on delete cascade,
  text       text not null,
  done       boolean not null default false
);

create table subscriptions (
  id          serial primary key,
  user_id     int not null references users(id) on delete cascade,
  plan        text not null check (plan in ('free','plus','mentor')),
  started_on  date not null default current_date,
  ends_on     date,
  payment_ref text                              -- empty in the prototype: no real payments
);
create index subscriptions_user_idx on subscriptions (user_id);

-- =========================== VIEWS FOR READING ===========================

create or replace view v_applicants as
select u.id as user_id, u.email, u.name, u.plan,
       p.target_subject, p.degree_title, p.gpa || '/' || p.gpa_scale as gpa,
       (select string_agg(test || ' ' || score, ', ') from test_scores t where t.user_id = u.id) as tests,
       case when p.any_country then 'anywhere' else (select string_agg(country_code, ', ' order by country_code) from applicant_countries c where c.user_id = u.id) end as countries,
       case when p.budget_eur_year = 0 then 'free only' when p.budget_eur_year is null then 'no limit' else '≤ €' || p.budget_eur_year end as budget,
       (select count(*) from applications a where a.user_id = u.id) as applications,
       (select count(*) from essays e join applications a on a.id = e.application_id where a.user_id = u.id and e.current_text is not null) as essays,
       u.created_at, u.last_login
from users u left join applicant_profiles p on p.user_id = u.id;

create or replace view v_strategy as
select a.user_id, u.email, un.name as university, pr.title as programme, un.country_code as country,
       a.status, a.target_deadline, a.deadline_is_official,
       (select count(*) from application_tasks t where t.application_id = a.id and t.done) as tasks_done,
       (select string_agg(e.kind, ', ') from essays e where e.application_id = a.id and e.current_text is not null) as essays_ready,
       (select count(*) from letter_threads th join letter_messages m on m.thread_id = th.id where th.application_id = a.id) as letters
from applications a
join users u on u.id = a.user_id
join programmes pr on pr.id = a.programme_id
join universities un on un.id = pr.university_id;
