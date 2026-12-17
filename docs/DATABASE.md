# ApplyPath — database design

Postgres (Neon, free plan, Frankfurt), connected to the Vercel project. Schema changes live in `db/migrations/NNN_name.sql` and are applied automatically, once each, in order (table `schema_migrations`).

## 1. How the data is organised

There are three groups of tables. Each has a different owner and a different lifecycle.

| Group | Tables | Who writes it | Changes |
|---|---|---|---|
| **Reference data** — the world of universities | `countries`, `universities`, `subjects`, `programmes`, `programme_requirements`, `programme_deadlines`, `scholarships`, `scholarship_countries` | ApplyPath team (seed / admin), plus programmes users find with AI search | Rarely; checked every admission cycle |
| **Applicant data** — what each user plans and writes | `applicant_profiles`, `applicant_countries`, `test_scores`, `applications`, `application_tasks`, `application_documents`, `essays`, `essay_interview_answers`, `letter_threads`, `letter_messages`, `letter_todos` | The user, through the app | Constantly |
| **Accounts & money** | `users`, `email_codes`, `subscriptions`, `user_state` | Sign-up, sign-in, plan changes | On events |

The **application** is the central idea. It is one row per *user × programme*, and it carries a status (`shortlisted → preparing → submitted → interview → offer / rejected / withdrawn`). Tasks, documents, essays and letters all hang off an application. So "what is Maria doing for Imperial?" is one join.

## 2. Diagram

```mermaid
erDiagram
  countries ||--o{ universities : has
  universities ||--o{ programmes : offers
  subjects ||--o{ programmes : classifies
  programmes ||--o{ programme_requirements : asks_for
  programmes ||--o{ programme_deadlines : has
  scholarships ||--o{ scholarship_countries : covers
  countries ||--o{ scholarship_countries : in

  users ||--|| applicant_profiles : has
  users ||--o{ applicant_countries : prefers
  users ||--o{ test_scores : took
  users ||--o{ applications : makes
  users ||--o{ subscriptions : pays
  users ||--o{ email_codes : receives
  users ||--|| user_state : snapshot
  programmes ||--o{ applications : target_of

  applications ||--o{ application_tasks : has
  applications ||--o{ application_documents : needs
  applications ||--o{ essays : has
  essays ||--o{ essay_interview_answers : built_from
  applications ||--|| letter_threads : has
  letter_threads ||--o{ letter_messages : contains
  letter_threads ||--o{ letter_todos : produces
```

## 3. Tables in one line each

**Reference**
- `countries` — code, name, region (europe / north_america / asia / oceania / other).
- `universities` — about 10 000 universities worldwide (open Hipo list) + QS 2027 and FT MiF 2026 ranks.
- `subjects` — the 9 subject areas used for matching.
- `programmes` — programme title, subject, city, tuition (EUR a year), official URL, intake. `origin` is `curated` (hand-checked), `user` (found by AI search) or `dataset` (open dataset).
- `programme_requirements` — one row per kind: academic, gre_gmat (with `policy`: required / optional / alternative / waivable), english (with `min_score`), documents.
- `programme_deadlines` — published rounds.
- `scholarships`, `scholarship_countries` — funding routes, and whether people living in Russia can apply.

**Applicant**
- `applicant_profiles` — target subject, degree, GPA and scale, experience, test plans, ranking level, budget (`0` = free only, `null` = no limit), funding, residence, goal.
- `applicant_countries`, `test_scores` — countries chosen; GRE / GMAT / IELTS / TOEFL scores.
- `applications` — the strategy (see above), with target deadline and whether it is official.
- `application_tasks` — completed checklist items.
- `application_documents` — CV, transcripts, references… with status todo / in_progress / ready.
- `essays` + `essay_interview_answers` — the statement / motivation letter, its word count, the AI's "main line", the programme's own essay question and word limit (`official_prompt`, `word_limit`), the AI check against admission criteria (`criteria`), and the interview it was written from.
- `letter_threads`, `letter_messages`, `letter_todos` — correspondence with admissions: an unsent draft (`status = draft`), a letter opened in the mail app (`opened`), one marked as sent (`sent`) and incoming replies with AI summaries; to-dos are taken from the replies.

**Accounts**
- `users` — email (unique), name, password hash (scrypt), plan, `email_verified`.
- `email_codes` — 6-digit codes for email confirmation and password reset (stored hashed, valid 15 minutes, max 5 attempts).
- `subscriptions` — plan history; Plus is written only by the server's upgrade action (12 months, demo payment marked `demo-no-charge`). `users.plan` + `users.plan_until` are the single source of truth; the Free limit of 2 programmes is also enforced on the server.
- `user_state` — a full JSON snapshot of the app. It restores the app on a new device and lets the app work offline.

**Views for reading**
- `v_applicants` — one line per user: subject, degree, GPA, tests, countries, budget, number of applications and essays.
- `v_strategy` — one line per application: university, programme, status, deadline, tasks done, essays ready, letters.

## 4. How data flows

```
App (browser) ──save──► PUT /api/state ──► user_state (JSON snapshot)
                                     └──► materialize() ──► applicant_profiles, applications, essays, letters… (one transaction)
App ──search──► GET /api/programmes ──► programmes ⨝ universities ⨝ requirements ⨝ deadlines
App ──AI finds a programme──► POST /api/programmes ──► universities + programmes (origin = user), visible to everyone
Sign-up ──► users + email_codes ──► code by email ──► email_verified = true
```

The app works **offline-first**. The browser keeps the working copy, and every change is sent to the server within about a second. The server stores the snapshot and, in the same request, writes it into the normalised tables. That is why the app stays fast, works without a connection, and the database is still fully queryable.

## 5. Principles used
1. **One fact in one place.** A university's name and rank live only in `universities`; programmes point to it with `university_id`.
2. **Foreign keys with `on delete cascade`** from user data to `users`. Deleting an account removes all of that person's data (GDPR-style "right to be forgotten").
3. **Constraints in the database, not only in code.** `check` on statuses and kinds, `unique` on (user, programme), (programme, kind), email.
4. **Indexes on what we filter by.** Country, subject, programme title, university name, user id.
5. **Secrets never in plain text.** Passwords and email codes are hashed. API keys live only in Vercel environment variables.
6. **Migrations, not manual edits.** Every change is a new numbered SQL file in git, so the schema is reproducible.
7. **Reference data is versioned by cycle.** `verified_on` on programmes, dates on deadlines.

## 6. Next steps when the product grows
- Make the server the source of truth per entity (`/api/applications`, `/api/essays`…) instead of syncing the snapshot. This is needed once several people (applicant + mentor) edit the same data.
- `essay_versions` table to keep every draft, with diffs for the mentor review.
- `payments` table linked to `subscriptions` when real payments arrive.
- File storage (Vercel Blob / S3) for documents, with `application_documents.file_url`.
- `audit_log` for admin actions and plan changes.
- Nightly job that re-checks deadlines and requirements and flags programmes not verified this cycle.
- Row-level access rules if mentors or universities get accounts.
