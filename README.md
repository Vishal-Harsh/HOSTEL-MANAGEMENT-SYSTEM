# Haven · Hostel Intelligence

A working local hostel operations product: a live dashboard, one real tool-calling AI agent, SQLite records, retrieved handbook passages, deterministic room matching, incident monitoring and approved actions.

## Open the app

1. Double-click **Start Haven.cmd**. Keep its window open.
2. Open **http://127.0.0.1:4173** in your browser.
3. Open **Haven.code-workspace** to edit the project in VS Code.

Node.js 24.15 or newer is required. Node 24.18 is installed on the development computer. No package installation, Python setup, vector database or cloud deployment is needed. If Haven is already running, open the address instead of starting another copy.

This project was created in the writable Codex output folder. The original `C:\AI AGENT` folder was read for configuration, not overwritten.

## API key

The server reads `LLM_API_KEY` from the process environment, a project-local `.env`, or your existing `C:\AI AGENT\.env`, in that order. An explicit `ENV_FILE` can identify a different file. The key is never returned to the browser.

When moving this project to another computer, copy `.env.example` to `.env` and replace the placeholder privately:

```dotenv
LLM_API_KEY=your_private_groq_key
LLM_MODEL=openai/gpt-oss-120b
PORT=4173
```

Do not paste the actual key into chat, source files or screenshots. `.env` and the local database are excluded from Git. The application currently uses Groq; a key from a different provider needs an adapter.

To check the key and actual tool calling, run `npm run verify:api`. This makes a small real provider request and prints only the result, not the key. Groq quotas and network availability still apply. The agent shows retries and explicit failures; ordinary dashboard tools remain available when the provider cannot respond.

## What to demonstrate

- **Overview:** capacity, usable vacancy, findings, service conditions and actual recent events.
- **Rooms & allocation:** choose a resident, compare eligible rooms, inspect exclusions and prepare a transfer.
- **Incident center:** severity-first priority queue, recurrence across locations and actual feedback comparisons.
- **Services & safety:** observed conditions, freshness, missing evidence and rules-based safety status.
- **Decisions:** review impact before an administrator approves; execution rechecks capacity and commits changes atomically.
- **Policy library:** search the actual local handbook, inspect retrieved source sections.
- **Notifications:** real saved in-app notices and clearly marked **unsent external drafts**.
- **Assistant:** ask ordinary questions; expand activity and evidence to inspect tools that actually executed.

Use the profile selector for Admin Aditi Menon, Parent Priya Sharma or Student Kiran Sharma. The parent/student profiles link to **S001**, initially in **B101**. Profiles are explicitly simulated identities for judging, not production authentication. Server-side restrictions still prevent a parent from reading another child's private records or approving actions.

## The important numbers

The seed contains **95 allocated residents, 120 physical beds and 25 usable vacancies**. S001 needs an accessible room; D101 is initially the only eligible alternative, with one free bed.

Close Maple / Block B through **Run a scenario**. This changes the database and triggers the monitor: **28 displaced residents**, **88 usable beds**, **7 beds short in total capacity**, but **11 residents without an eligible alternative**. The distinction matters: four remaining beds are in a hostel whose eligibility rules do not fit those displaced residents. The relocation plan can move **17**, with **11 still needing administrator-arranged accommodation**. The algorithm never invents beds or exceeds a room's capacity.

The example semester balance for S001 is **₹12,400**: ₹6,400 overdue hostel fees and ₹6,000 upcoming mess fees. Due dates are seeded relative to initialization. These are fictional ledger records; no money is collected.

## How it works

One Node process serves the interface, maintains SQLite and calls Groq. The model selects allowlisted tools, observes results, and can request more information. Arithmetic, priority bands, matching, recurrence, stale-data detection and approval checks run in code. SQLite FTS5 retrieves sections from `policies/handbook.md`; the model cites them. This is real retrieval-augmented generation with lexical search, appropriate for a small handbook, without embeddings.

The monitor checks mutations immediately and reevaluates every 5 seconds; the dashboard refreshes about every 3 seconds while visible. Observation timestamps remain distinct from refresh time. Scenario changes are actual writes to fictional records, not animated mock data.

The model cannot approve its own actions, execute arbitrary SQL, send external messages, or collect payments. Batch matching is a deterministic constrained-first heuristic, not a proof of global optimality.

## Tests and supporting documents

```text
npm test
npm run check
npm run verify:api
node scripts/live-acceptance.mjs payment
```

`npm test` runs isolated databases and a temporary local HTTP server; it does not alter the demonstration database or call a paid model. The live acceptance script uses real Groq calls and consumes provider quota. It saves measured outcomes in `LIVE_TESTS.json`; the named argument runs one capability. Run the full suite only when sufficient quota and stable connectivity are available.

- `DESIGN.md`: problem analysis, requirements mapping, revised architecture and implementation decisions.
- `SCHEMA.md`: actual database columns and constraints.
- `DEMO.md`: a short competition walkthrough and all ten query prompts.
- `AUDIT.md`: verified behavior, remaining limitations and judge-facing explanations.

## Replay and recovery

**Recover simulated outages** restores services and availability while keeping transfers, requests and audit history. It is not a reset.

For the original demonstration state, stop Haven, then run `node scripts/reset-demo.mjs --confirm`. This backs up the existing local database before creating fresh fictional data. Restart Haven afterwards. Never use this demo reset with real institutional records.

To reindex edited handbook sections, stop Haven and run `node scripts/reindex-policies.mjs`, then restart it. Scoring weights and thresholds are stored in the SQLite `config` table; their initial values and explanations are in `DESIGN.md` and `src/db.mjs`.

## Troubleshooting

- **Port in use:** open the existing app, or set a different `PORT` in `.env` and use that address.
- **Model key rejected:** update the private `.env` and use the key verification command. Do not replace it in browser code.
- **Rate limit:** wait for the displayed retry period. Fresh enquiries and focused questions reduce token use.
- **Connection failure:** the key can be valid while DNS or the internet is unavailable. The client reuses secure connections and retries within a bounded time; no answer is fabricated.
- **Pending proposal expired/conflicted:** generate a new proposal from current records. Proposals expire after 30 minutes.
- **No eligible vacancy:** inspect exclusions. Only an administrator can arrange an appropriate temporary accommodation; the app does not bypass hard constraints.

All campus records, staff contacts and handbook policies are demonstration data. External notifications remain unsent drafts. The app listens only on this computer and is intended for a local competition demonstration.
