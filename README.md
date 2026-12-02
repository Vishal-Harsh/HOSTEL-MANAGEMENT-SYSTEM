# Haven Hostel Platform

The web portal at `/` supports independent and college hostel workspaces. Admins can create a workspace and add roster records. Students join using their student ID and the phone number on their record. Both portals use a phone number and one-time code for sign-in. If an account matches several hostels, the user selects one after OTP verification. Students can submit support requests and hostel admins can update their status and reply.

## Start the local portal

From PowerShell with Node.js 24.15 or later:

```powershell
$env:PORTAL_LOCAL_OTP = "1"
npm start
```

Open http://127.0.0.1:4173/. The local preview displays the verification code in the browser. Use fictional phone numbers in this mode. The preview code is disabled when `NODE_ENV=production`.

Admins can review applications, import a student roster from CSV, mark attendance, post fees, record payments received outside Haven, and update facility status. Students see their own attendance and fees and can check facility updates. Applicants use the Student portal and enter the full registered hostel name. After approval, the hostel shares the assigned student ID so the applicant can join with OTP.

Set `PORTAL_AI_ENABLED=1` and configure the existing Groq API key to show Ask Haven. The assistant can answer from a limited set of role-appropriate hostel records. It can draft a student support request for review before the student sends it.

## Hosted pilot

Set these in the server process environment. Keep provider secrets in the hosting platform's secret store.

| Setting | Purpose |
| --- | --- |
| `NODE_ENV=production` | Enables secure session cookies and disables the demo APIs and on-screen OTP |
| `HAVEN_PUBLIC_ORIGIN` | Exact HTTPS origin, such as `https://haven.example.com`, without a trailing slash |
| `PORT`, `HAVEN_BIND_ADDRESS` | Internal port and listen address. The bind address defaults to `127.0.0.1`. |
| `HAVEN_DB` | SQLite database file on persistent storage. Use one app process and set up backups and a restore procedure. |
| `PORTAL_OTP_SECRET` | Dedicated random secret of at least 32 characters |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Live SMS credentials and an approved sender for your destination |
| `HAVEN_PROXY_IP` | Optional trusted reverse proxy address. The proxy must overwrite `X-Forwarded-For` with the actual client IP. |

Terminate HTTPS at the reverse proxy and preserve the public `Host` header when forwarding to Haven. Use `GET /api/portal/health` through that proxy to check that the app and database respond. It does not send an SMS or check the payment provider. Use a new production database file if the existing database contains demo workspaces.

### UPI QR pilot

The fee page supports Razorpay UPI QR for one explicitly configured hostel workspace. Set `HAVEN_UPI_TENANT_ID`, `HAVEN_RAZORPAY_ACCOUNT_ID`, `HAVEN_RAZORPAY_KEY_ID`, `HAVEN_RAZORPAY_KEY_SECRET`, and `HAVEN_RAZORPAY_WEBHOOK_SECRET`. Enable QR Codes on that merchant account and register the webhook at `<HAVEN_PUBLIC_ORIGIN>/api/portal/payments/razorpay/webhook` for `qr_code.credited`. Start with the provider's supported test setup and verify the flow before using live credentials.

Haven creates a single-use QR for the fee amount. It records the payment after a signed event confirms the amount, currency, merchant and captured payment. Admins can check online payment status from the fee record. If a QR request was interrupted and needs review, use the attempt ID recorded in the provider's QR notes (`haven_checkout_id`) to reconcile it before collecting payment another way. Direct bank integrations, refunds, and merchant onboarding for multiple hostels are outside this pilot.

## Original AI agent demo

The information below describes the original demonstration APIs and sample data. The new portal uses separate records and does not load the demo interface.

Haven is a tool-using AI agent demonstrated in a fictional hostel operations setting. It interprets questions, selects approved tools, checks local records and handbook passages, and explains evidence or prepares an action for a human to review.

Haven is an AI agent prototype, not a hostel management system. It has no connection to a real campus, identity provider, payment service, CCTV, maintenance system, email, or SMS provider. The dashboard is a demonstration console for inspecting the agent’s evidence and the fictional data it uses.

## What the agent can demonstrate

- Look up student context and recorded fee ledgers within the active demo persona’s scope.
- Compare eligible rooms and explain constraints and preferences.
- Retrieve handbook passages from a SQLite FTS5 index.
- Summarize recorded facilities, safety checks, complaints, and feedback.
- Record a complaint when requested, or prepare leave, transfer, relocation, maintenance, and escalation proposals.
- Require a demo administrator to review and approve sensitive proposed actions before they execute.
- Show tool calls, evidence, simulation events, and the resulting audit trail.

Room matching, priorities, capacity calculations, and action validation are computed by application code. The model chooses tools and explains their results; it cannot run arbitrary SQL or approve its own actions. Simulated events change the local fictional database only.

## Architecture

```text
Question → Haven agent → approved tool → SQLite / handbook search
                    ← evidence ─────────────┘
                    → answer or pending action for human review
```

- **Interface:** HTML, CSS, and JavaScript in `public/`.
- **Server and domain rules:** Node.js in `server.mjs` and `src/`.
- **State and policy retrieval:** local SQLite database, including FTS5.
- **Model provider:** Groq chat-completions API; configure the model and key privately.

All seeded records and policy content are fictional. Assistant requests and tool results used to answer them are sent to the configured model provider. Do not use real personal data with this demo.

## Run locally

Requires Node.js 24.15 or later.

1. Copy `.env.example` to `.env` and set your Groq key and model:

   ```env
   LLM_API_KEY=your_api_key
   LLM_MODEL=openai/gpt-oss-120b
   PORT=4173
   ```

2. Start the local agent:

   ```bash
   npm start
   ```

3. Open <http://127.0.0.1:4173>.

The application uses Node’s built-in SQLite support and declares no npm package dependencies. Without a configured API key, the local demonstration console remains available, but model enquiries cannot run.

## Project map

- `src/agent.mjs` — model/tool loop and evidence checks.
- `src/tools.mjs` — approved tool schemas, validation, and handlers.
- `src/domain.mjs` — deterministic calculations, authorization scope, retrieval, and proposals.
- `src/db.mjs` — SQLite schema, seed data, and handbook indexing.
- `public/` — agent interface and evidence console.
- `policies/handbook.md` — fictional source handbook.
- `scripts/` — local verification, database reset, reindexing, and demo support.

## Prototype limits

Demo profile switching is not authentication. The server binds to loopback, and seeded profiles are for demonstration only. Sensitive changes require the demo administrator’s approval, but this does not make the prototype suitable for real resident data or production operations. Notifications are saved in-app or shown as unsent external drafts; no external message is sent.

## Checks

```bash
npm test
npm run check
npm run verify:api
```

`verify:api` contacts the configured model provider. The automated tests use fictional records and mocked model responses unless explicitly run through the live acceptance script.
