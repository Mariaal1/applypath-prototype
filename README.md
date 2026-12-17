# ApplyPath — graduate admissions planner (prototype)

ApplyPath helps applicants from Russia choose master's programmes abroad and plan their applications.

**Flow:** profile → matched programmes (with gaps, ranking, rough chances, tuition) → application strategy and dated checklist → statement / motivation letter → document folders per university.

## Run locally
The app is plain ES modules, so it needs a local web server (opening `index.html` as a file will not load the modules):

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## What works where
| Feature | GitHub Pages / local | Claude artifact |
| --- | --- | --- |
| Profile, matching, catalogue (70 programmes), rankings, strategy, calendar export, fee budget, document folders | ✓ | ✓ |
| Letter interview and drafting with Claude, voice input, university lookup with web search, tuition check | — | ✓ |

## AI on the website (Vercel)
`api/claude.js` calls an LLM from the server. Add ONE key in Vercel → Project → Settings → Environment Variables, then redeploy:
- `GEMINI_API_KEY` — key from Google AI Studio (aistudio.google.com). Text and searches use `gemini-4-hydrogen` (searches with Google Search grounding); if it is busy or unavailable, the site falls back to `gemini-3-flash-preview`, then `gemini-3.1-flash-lite`. Owner check: `/api/claude?diag=1`. Override with `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL`.
- `TAVILY_API_KEY` (optional) — web search through Tavily (tavily.com) for programme, fee, funding and contact lookups. The model writes 1–3 search queries (cheap Flash-Lite), Tavily returns pages, and the answer is written only from those pages with their links. Replaces Google Search grounding, which has a small quota on free Gemini keys. 1 Tavily credit per query (basic depth).
- No key at all: if neither key is set, `api/claude.js` uses **Vercel AI Gateway** with the project's own OIDC token (Vercel adds it to every function call). This works once the Vercel team has AI Gateway credit (the free monthly credit needs a payment method on the team). Model: `AI_GATEWAY_MODEL` (default `google/gemini-2.5-flash`). Web search is off in this mode.
- or `ANTHROPIC_API_KEY` — paid Claude API.

## Data
- Programme requirements and deadlines: official university pages, checked December 2026.
- Rankings: QS World University Rankings 2027; FT Masters in Finance 2026.
- World university list: [Hipo university-domains-list](https://github.com/Hipo/university-domains-list) (MIT licence).

Requirements change by intake: always confirm on the official page before applying.
