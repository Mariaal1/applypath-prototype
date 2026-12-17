# ApplyPath — monetisation and AI roadmap (for the presentation)

*Status: the MVP has the plans screen and paywall moments as a prototype (no real payment). Paid AI models are **not** in the MVP; this document describes how they would be added later. Prices are the author's hypothesis, not tested willingness to pay.*

---

## 1. The user journey and where money comes in

| Stage | What the user gets | Plan |
|---|---|---|
| 01 Profile | One-page questionnaire, saves as you go; background and target field kept apart (field changers supported) | Free |
| 02 Matches | 70 hand-checked programmes with ranking (QS 2027 / FT MiF 2026), rough admission chance, gaps; worldwide search with AI; scholarships and free routes | Free |
| 03 Shortlist | Up to **2 programmes** free | **Paywall at the 3rd programme** |
| 04 Strategy | Dated checklist, deadlines, calendar export, exam guide (GRE vs GMAT, IELTS vs TOEFL) | Free for 2 programmes |
| 05 Statement | AI interview (text or voice) → draft → "what went in / what was left out" → revisions | **1 free draft**, then Plus |
| 06 Documents | A folder per programme with a checklist and files | Free for 2 programmes |
| 07 Letters | AI-drafted emails to admissions, opened in the user's own mailbox; reply summaries and to-dos | Free for 2 universities |

**Why the paywall sits at the 3rd programme**
- By then the user has seen the full value on *their own* universities: matches, chances, a dated plan and a real draft.
- People typically apply to 4–6 programmes, so the 3rd programme is the moment they are committed to applying.
- Agencies sell in the same unit — *number of programmes* — so the comparison is natural for the user.

**Secondary trigger:** the 2nd AI-written statement. It matches our biggest cost (long-form generation) but blocks the core value, so it is secondary.

**Registration (email)** is asked only when it is needed: when upgrading (the plan is tied to the email) and when writing to universities (letters open in the user's own mailbox). Everything before that works without an account. In the interface the account is a small icon in the header.

---

## 2. Plans

| | **Free** | **Plus** | **Plus + Mentor** *(later)* |
|---|---|---|---|
| Price | 0 ₽ | **10 000 ₽ per admission cycle** | 30 000 ₽ per admission cycle |
| Programmes on the shortlist | 2 | Unlimited | Unlimited |
| AI statements / motivation letters | 1 | One per programme, unlimited revisions | Same + human review |
| AI search (programmes, fees, funding) | Limited | Unlimited | Unlimited |
| Letters to universities | 2 | Unlimited, with reply summaries | Same |
| Deadline reminders by email | — | ✓ | ✓ |
| Human expert | — | — | CV + statement review, one 45-min strategy call |

One payment per cycle (not a monthly subscription): applying is a 6–9 month project, and a monthly plan feels like a trap to students.

**Price anchors (from our research)**
- UniPage full support: 200 000 ₽ for a package of 2 programmes; 350 000 ₽ for 5 programmes; personal plan 38 700 ₽.
- StudyU: programme selection from $700, admission support from $1 000.
- INTAKE (direct analogue): dated plan only in paid Plus.

ApplyPath Plus at 10 000 ₽ is ~5% of an agency package for 2 programmes.

---

## 3. Unit economics of AI (estimate)

Rough token budget per user per admission cycle on Plus (5 programmes):

| Task | Calls | Tokens per call (in / out) |
|---|---|---|
| Interview questions | ~40 | 3k / 0.2k |
| Statement drafts + revisions | ~15 | 6k / 1.5k |
| "What went in / left out" | ~15 | 5k / 0.5k |
| Letters + reply summaries | ~20 | 2k / 0.4k |
| Web searches (programmes, fees, contacts) | ~20 | grounded search |

≈ 0.3M input + 0.05M output tokens, plus ~20 grounded searches.

At Gemini Flash-class list prices (≈ $0.30–0.75 per 1M input, $2.50–3.75 per 1M output, Nov–Dec 2026) this is **well under $1 per user per cycle**. Search grounding is free up to a monthly quota, then about $14 per 1 000 prompts.

→ AI cost is ~1% of the Plus price. The real costs are acquisition and the human Mentor tier.

*Prices change often. Re-check the provider price pages before quoting.*

---

## 4. How paid AI models would be added later (not in the MVP)

### Today (prototype)
The prototype has two working versions. Both use the same interface and the same AI prompts.

| Version | Where AI comes from | Accounts and database | When to use it |
|---|---|---|---|
| **Website** (applypath-prototype.vercel.app) | Server endpoint `api/claude.js` with the owner's **Gemini** key (free tier) or a Claude key. The browser never sees the key. Default model `gemini-3.8-flash`, fallback `gemini-2.5-flash`. | Yes: email + code, Postgres, sync between devices | The real product prototype. AI works once `GEMINI_API_KEY` is set in Vercel |
| **claude.ai version** (private link) | The page asks Claude through the viewer's own claude.ai account. No key needed | No (data stays in the browser) | Demo and backup for the presentation; works even if the website has no key |

If the website runs without a key, it does not break: the AI coach is replaced by a step-by-step interview with an outline built from the answers, plus a small model that runs in the browser (about 388 MB, needs a modern computer). Search buttons say that AI search is off.

### Options for where AI runs later

| Option | Quality | Cost | Privacy | Main drawback | Verdict |
|---|---|---|---|---|---|
| **1. Our server key, one provider** (today) | High (Flash class) | Free tier, then well under $1 per user per cycle | Free tiers may use prompts for training | One provider; limits of the free tier | Keep for the MVP |
| **2. Model router by task and plan** | Highest where it matters (strong model for statements) | Pay only for Plus users' heavy tasks | Paid endpoints for personal data | Needs server plan checks and quotas | **Next step after payments** |
| **3. Fallback chain** (Gemini → Claude → Groq) | Same as main model | Small extra | Depends on each provider | More code and monitoring | Add with option 2 |
| **4. Larger model in the browser** (1.5–3B, WebGPU) | Medium: fine for questions, weak for full statements | Free for us | Best: text never leaves the device | 1.5–2 GB download, needs WebGPU, poor on phones | Offline / privacy mode only |
| **5. User brings their own key** | High | Free for us | User's own account | Confusing for students | Only for power users |
| **6. Keyless free public APIs** | Unpredictable | Free | Unknown data handling | Can disappear any day | Not for personal statements |
| **7. Our own fine-tuned or hosted open model** | Medium–high, tuned to admissions | GPU hosting cost | Full control | Needs data, MLOps, money | Only at scale |
| **8. Human review on top of AI** (Mentor tier) | Highest | Expert time (main cost) | Under contract | Does not scale for free users | Paid tier, see section 2 |

### Next: a model router by task and plan

| Task | Free | Plus | Mentor |
|---|---|---|---|
| Short questions, extraction, summaries | Free Flash-Lite model | Fast model (Flash / Haiku class) | Same |
| Web search with sources | Free grounded model (daily quota) | Grounded model, higher quota | Same |
| Statement / letter writing | Fast model, 1 draft | **Strong writing model** (Sonnet / Pro class) | **Strongest model** (Opus class) + human review |

**What has to be built**
1. **Plan check on the server.** The endpoint reads the user's plan (from the account) and picks the model. The client cannot ask for a better model than its plan allows.
2. **Quotas and limits per plan.** Requests per day, searches per day, drafts per programme; a clear message when a limit is hit, with the upgrade offer.
3. **Fallback chain.** If the main provider is rate-limited or down: Gemini → Groq (free open models) → friendly retry message.
4. **Caching.** Search results and fee checks are cached per query (already done in the browser for the finder); the server cache would share them between users for public facts such as fees and deadlines.
5. **Privacy.** Statements contain personal data. Free tiers of some providers may use prompts to improve models, so paid users go only through paid endpoints with no training on data. Free users get a clear notice.
6. **Payments.** Accounts with email codes and the plan stored on the server already exist; still needed: a payment provider that works for students from Russia, receipts, and real email delivery (Resend key and our own domain).
7. **Measurement.** Paywall view → upgrade conversion, drafts per user, cost per user, refund requests.

### Not in the MVP on purpose
Real payments, model routing by plan, human mentors, email reminders. (Accounts with email codes and a Postgres database are already in the prototype.) The MVP tests the behaviour first: **do users reach the 3rd programme, and do they click "Get Plus"?**

---

## 5. What to test with users next
- How many reach the paywall (≥ 3 programmes) and how many click "Get Plus".
- Is "per admission cycle" understood better than a monthly plan?
- Price sensitivity: 5 000 / 10 000 / 15 000 ₽ in three cohorts.
- Do field changers (e.g. biology → CS) find a realistic path (bridge / conversion programmes)?
