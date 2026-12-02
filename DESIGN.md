# Haven — implementation design and competition requirements

Status: architecture reviewed before application implementation. Local competition prototype; all seeded campus records and policies are fictional and clearly labeled. One AI agent, one application process, one durable SQLite database. No external messages, payments, or campus integrations are claimed.

## Phase 1 — complete problem analysis

1. Core problem: an AI agent needs approved tools and current evidence to answer hostel operations questions and prepare explainable recommendations.
2. Users: people evaluating or operating the agent through fictional parent, student and administrator demo personas.
3. Goals: parents understand their child's finances, accommodation and issues; students request help and accommodation; administrators prioritize incidents and allocate usable beds fairly.
4. Inputs: authenticated demo persona, natural-language enquiry, student profiles/preferences, recorded charges/payments, room allocations, complaints, feedback, observations, policy documents and explicit simulation events.
5. Outputs: calculated facts with timestamps, eligible alternatives and exclusions, priorities, policy excerpts with sources, action proposals, approved database changes and in-app notifications.
6. Required information: student eligibility/accessibility/budget, active allocation, physical and usable capacities, current room/block condition, responsible staff, incident history, fee ledger, observations, policy version and deadlines.
7. Frequently changing: allocations, service/security observations, complaints, action statuses, payments, arrivals, outages and time-based waiting thresholds.
8. Relatively static: buildings, room features, staff contacts, policy documents and configured scoring weights. These remain editable configuration/data, not answers.
9. Decisions: which tools to call, whether evidence suffices, priority/escalation, eligible alternatives, whether a plan is feasible, who is affected, and what approval is needed.
10. Actions: submit complaint/leave/room-change requests; prepare transfer/relocation/maintenance/escalation proposals; approve valid changes; create internal notices and unsent external notification drafts.
11. Monitoring: recompute after every mutation and periodically for aging/staleness; deduplicate findings; retain event and action evidence.
12. Prioritization: severity bands dominate; within bands waiting time, affected students, safety, facility impact and recurrence have explicit configurable weights.
13. Optimization: eliminate hard-constraint violations, prioritize displaced/accessibility needs, rank preferences reproducibly, reserve beds within a plan, and report shortages. Constrained-first batch matching is explicitly a heuristic, not global optimality.
14. Real time: application-generated changes are real database mutations; dashboard polling target is 3 seconds. Observation age is separate from UI refresh. No IoT or camera integration is asserted.
15. External information: only the chosen LLM service. Real university feeds/documents are optional future inputs. Never invent institution rules.
16. Database: SQLite relational tables, foreign keys, checks, indexes and transactions; no browser storage as authoritative data.
17. Documents/RAG: a small labeled demonstration handbook, chunked by policy section, indexed in SQLite FTS5 and retrieved by relevance; no vector store/embedding service needed for this corpus.
18. APIs: local application endpoints and Groq's real chat-completions API. No payment/SMS/CCTV integrations for this build.
19. Deterministic logic: fees, time windows, occupancy, stale data, severity bands, trends, eligible rooms, score breakdowns, capacity revalidation and role checks.
20. LLM: interprets requests, selects and sequences tools based on results, and explains retrieved evidence. It cannot execute SQL or approve its own proposed actions.
21. State: persistent allocations, conditions, findings, requests, proposals and notification/audit records; per-request bounded agent history.
22. Memory: short session conversation context only; operational history comes from the database. No separate memory/vector service.
23. Notifications: real persisted in-app notices, scoped to affected students/guardians; external notifications explicitly remain unsent drafts.
24. Approval: admins approve transfers, relocation batches, maintenance/escalation and leave decisions. Urgent findings are displayed immediately rather than waiting for approval.
25. Security: explicit simulated demo identities; server-bound roles/child links; parameter validation, prepared SQL, no key exposure, loopback binding, origin/CSRF checks, bounded tools, sanitized errors, untrusted document/complaint text never instructions.
26. Failures: missing records, invalid input, no eligible room, no policy match, stale observations, unknown staff, zero wardens, conflicting plans, duplicate approval, DB failure, model timeout/quota/auth errors and rejected tool calls return explicit recoverable results.

### Mandatory requirement → component mapping

| Requirement | Required data | Tools | Database / retrieval / API | Agent decision | Deterministic logic | Action/output | UI |
|---|---|---|---|---|---|---|---|
| Payment | Child, charges, due dates, payments | student_context, payment_summary | SQLite; LLM explains | Identify semester and overdue/upcoming amounts | Integer minor-unit ledger arithmetic | Itemized balance and dates | Parent financial card, agent evidence |
| Room availability | Room/block status, allocations, features, eligibility, preferences | campus_status, room_options | SQLite + decision engine | Obtain profile and compare viable options | Hard filtering, reproducible weighted scores | Ranked rooms, exclusions, optional proposal | Occupancy grid, recommendation cards |
| Occupancy/warden ratio | Active allocations, capacities, staff assignments | campus_status | SQLite | Explain usable vs physical capacity, staffing gaps | Counts, percentages, zero-safe assigned/on-duty ratios | Block metrics and shortages | Capacity chart and block table |
| Facilities | Water/Wi-Fi/electricity/laundry/study-room observations | campus_status | SQLite | Flag failures, stale or missing evidence | Status and observation-age rules | Current service conditions and impact | Service matrix |
| Warden/support | Child's block, staff, escalation contacts | student_context, campus_status | SQLite | Select responsible support | Allocation-to-staff joins | Recorded contacts and escalation route | Support card |
| Safety | CCTV/guard/entry observations, safety complaints, incidents | campus_status, issue_analysis | SQLite + rules | Describe evidence and uncertainty | Critical/degraded/unknown/normal rule bands | Affected area, escalation proposal | Safety panel and incident center |
| Rules/leave | Policy chunks, student, proposed leave dates | search_policies, student_context, propose_action | SQLite FTS5 document retrieval | Retrieve relevant policy, ask for missing dates | Date validity; recorded policy approval requirements | Cited guidance, pending leave request | Policy library, source chips, request form |
| Food feedback | Timestamped ratings/categories, unique reporters, comparison period | issue_analysis | SQLite aggregation | Is pattern supported by sample? | Current/prior windows, shares, counts | Qualified trend and intervention recommendation | Trend panel and evidence |
| Room problem | Current room, complaints, service status, candidates | student_context, issue_analysis, room_options, propose_action | SQLite + ranking | Repair vs transfer; investigate constraints | Complaint priority and feasible alternatives | Repair/transfer proposal | Agent decision card and approval queue |
| Serious issues | Open complaints, safety/services, affected allocations, notices | issue_analysis, campus_status, plan_relocation, propose_action | SQLite + monitoring | Prioritize affected areas and action | Severity-first sorting; affected-student matching | Urgent finding, plan, in-app notice/draft | Alert center, activity, approval preview |

### Scope priorities

MUST BUILD: all ten capabilities; persistent schema/sample data; actual model-selected tools; document retrieval with sources; role-scoped data; room constraint/ranking explanations; priority/recurrence/capacity/safety functions; live event simulation; approval-based actions; real activity trace; polished responsive dashboard; failure handling and tests.

SHOULD BUILD: batch relocation with unmet-demand reporting; parent/student forms; scenario recovery/reset for disposable sample data; tool evidence inspector; financial and feedback charts; test/report artifacts.

ONLY IF TIME REMAINS: real institutional identity, real notifications/payment integrations, document uploads, semantic embeddings for a much larger corpus, forecasting beyond confirmed demand. No multi-agent runtime, training, microservices or separate vector database.

## Phase 2 — architecture

```mermaid
flowchart TD
  U[Parent / Student / Admin dashboard] --> S[Local server: demo session, validation, permissions]
  S --> A[One Groq LLM tool-calling agent]
  A --> T[Allowlisted read, analysis and proposal tools]
  T --> D[(SQLite operational records)]
  T --> R[SQLite FTS5 policy retrieval]
  T --> E[Deterministic analytics and allocation]
  D --> E
  R --> A
  E --> A
  A --> U
  M[Mutation events + periodic monitor] --> E
  E --> F[Findings and action proposals]
  F --> H[Human approval]
  H --> V[Revalidation + atomic transaction]
  V --> D
  V --> N[In-app notices / unsent external drafts / audit]
  N --> U
```

Mandatory components solve a direct requirement: UI exposes conditions/actions; server controls access; SQLite stores changing records; rules ensure reproducible arithmetic; retrieval grounds policy answers; model chooses tools; monitor responds without a question; approval protects consequential changes. All are modules in one process. Conversation memory is bounded and optional to decisions. Embeddings, vector services, orchestration frameworks and cloud hosting are unnecessary for this local build.

## Phase 3 — strict review and revised design

- A ten-topic chatbot is insufficient: the outage → affected residents → alternatives → approved changes workflow is the main demonstration.
- A key alone is not proof of a working model: validate authentication and actual multi-step tool use; report unavailable AI honestly while dashboard functions remain useful.
- Physical occupancy is allocation count, not live presence. Closing a room never deletes residents or creates vacancies there.
- Raw vacancy is not allocatable vacancy. Eligibility, accessibility, price and status apply before preferences.
- High occupancy is pressure, not illegal overcrowding. Report actual over-capacity rooms and projected eligibility-specific shortages separately.
- No invented safety number: observations and incident bands determine state; old evidence is unknown/stale.
- Duplicate complaints and repeated monitor runs must not inflate affected-student counts or create duplicate alerts.
- No unsupported policy: demonstration handbook provenance is visible. No relevant retrieval means no policy answer.
- Plans expire and are rechecked in a transaction; double approval is idempotent and conflicts produce a new-plan instruction.
- Demo profile switching is explicitly simulated access, not production authentication; role enforcement still occurs on every server tool/action.
- No public deployment or external dispatch is necessary for the local competition demonstration. No secret is copied into public files.

## Phase 4 — minimum tool contracts

All tools accept JSON objects, reject unknown properties, validate enums/IDs/lengths and re-check authorization. All return `{ok,data}` or `{ok:false,error:{code,message}}` plus source/observation timestamps in data. Missing results are not fabricated. User text and returned excerpts are untrusted evidence. None accepts SQL, code, arbitrary URLs or recipients.

| Tool / kind | Inputs (types) | Output / source | Use / do not use | Validation, errors and security |
|---|---|---|---|---|
| student_context / read | student_id?: string | Profile, current allocation, room, responsible staff, requests; SQLite | Child/student context; not global analytics | Parent/student bound to own ID; admin must specify ID if ambiguous; NOT_FOUND/FORBIDDEN |
| payment_summary / read | student_id?: string | Charges, payments, due dates, outstanding; SQLite | Fees and upcoming payments; not payment execution | Own student only; integer money; missing ledger distinct from zero |
| campus_status / read | section: enum(all,capacity,facilities,safety,wardens) | All-block aggregates, current observations, timestamps; SQLite | Availability, support, services, security; not individual dossiers | One complete campus call avoids needless per-block calls; no private student dossiers |
| search_policies / read | query: string | Ranked chunks with document, section, version, excerpt; local documents + FTS5 | Rules/leave/timings/fee policy; never current balances/availability | Bounded query, safe FTS tokens, no matches explicit; excerpts cannot instruct tools |
| issue_analysis / analysis | category?: enum, scope?: enum(campus,my_block) | Priorities, recurring groups, feedback trends; SQLite + rules | Complaints, urgency and patterns; not definitive root cause | Derive my_block from authenticated demo profile; preserve all-category urgency even when filtering; hide other reporter identities/text; sample-size caveat |
| room_options / analysis | student_id?: string | Campus vacancy, considered rooms, rejections, score details, best candidates; SQLite | Individual room recommendation; not immediate allocation | Use recorded constraints and preferences; model cannot invent preference overrides; no candidate represented with exclusions |
| plan_relocation / analysis | block_id: string | Proposed moves, constraints, remaining unmet need; SQLite + heuristic | Affected block recovery; not routine policy enquiries | Admin only, deterministic order, no double-use of beds, no mutation |
| propose_action / action | kind: enum(transfer,relocation,maintenance,escalation,leave), student_id?: string, room_id?: string, block_id?: string, complaint_id?: integer, reason: string, departure?: date, return_date?: date | Persisted pending proposal with impact preview; SQLite | User requests action/preparation; not auto-approval | No self-approval; restricted roles; validated targets/date ranges; action must be read back |

Additional action tool: `submit_complaint(category: enum, description: string, student_id?: string, affected_count?: integer)` persists the user's requested report, validates scope and text, applies deterministic severity floors and returns the saved ID. It must not be called merely because a user asks about an existing problem. Application forms use the same domain service. Application-only actions include inject/recover scenario, approve/reject proposal and resolve permitted issues. Approval is never a model tool. External notifications stay drafts.

## Phases 5–6 — persistence and retrieval

Tables and exact constraints are defined in `src/db.mjs` and documented in `SCHEMA.md`. Store hostels/blocks, rooms, students, staff, active/historical allocations, charges/payments, observations, complaints, feedback, requests/proposals, events, notifications and config. FTS5 indexes policy chunks from human-readable markdown documents. PK/FK/NOT NULL/CHECK/unique active allocation and room capacity triggers enforce invariants. Parameterized SQL is universal; mutations are atomic.

Required demonstration policy sections: residence/timings/visitors; weekend leave and approvals; room change/eligibility/accessibility; mess and fees; complaint escalation; safety/emergency procedures. Chunk at headings, keeping each complete rule section together (roughly 100–350 words). Index title/body with FTS5; use bounded lexical relevance plus explicit synonyms, return at most four source chunks. This is retrieval-augmented generation without embeddings, appropriate to a small exact-policy corpus. No result means ask for the official policy; conflicting versions are not silently merged. Live occupancy and payment facts never come from documents.

## Phases 7–15 — decision and protection rules

- Hard constraints: usable room/block, free bed, permitted eligibility, accessible room when needed, affordable semester room cost and one active assignment per student. Soft scores: preferred hostel/block, room type, floor, quiet/study facilities. Show score terms and every rejected-room reason. Stable room IDs break ties.
- Batch relocation: prioritize accessibility needs and fewest eligible options, then request/assignment age and student ID. Greedily reserve one proposed bed at a time; explain non-global-optimality and unresolved demand. Execution validates all moves and commits all or none.
- Priority: critical/high/medium/low bands cannot be crossed by age bonuses. Configurable within-band weighted sum of capped waiting hours, unique affected students, safety flag, essential-service impact and recurrence. Critical safety categories have a deterministic minimum severity. LLM classification may suggest a category, but rules enforce severity floors.
- Recurrence: group same category by room/block/hostel/facility within configured windows; show incident count, dates, unique affected residents, and comparison-period evidence. A pattern is not a proven common cause.
- Occupancy: occupied / configured physical beds ×100; separately occupied / usable beds and actual occupants in closed rooms. Configurable pressure thresholds 85%/95%; >100% is over-capacity, not merely high occupancy. Confirmed unallocated arrivals and closures drive projected shortages.
- Monitor: recalculate on mutations and timer, expose evaluation time and underlying observation time, persist incident events; deduplicate unchanged findings. Simulation writes real data, including outage observations/complaints and closure states. Recovery restores availability without undoing actual transfers.
- Safety: active critical incident → critical; failed security/essential services → degraded; missing/old checks → unknown; otherwise no recorded current issue. Never claim guaranteed safety.
- Notification: approved actions create real in-app notices linked to student IDs and unsent external drafts. No SMTP, SMS, real payments or external dispatch.
- Guardrails: server session role, secure HTTP-only same-site cookie, CSRF token and origin validation for mutations, loopback-only host, body/tool/rate/iteration limits, no arbitrary SQL, HTML escaping, restrictive CSP, sanitized provider errors, server-only key, untrusted text boundaries, concise trace without chain-of-thought.

## Phases 16–18 — product and implementation

Visual thesis: a calm operational workspace with a navy navigation rail, crisp white surfaces, blue/teal capacity indicators and restrained amber/red incident accents. Overview, Rooms, Incident center, Services & Safety, Decisions, Policies and Activity share an evidence-backed assistant. Parent and student profiles receive appropriate summary cards/forms rather than separate applications. Use readable typography, responsive layout, explicit loading/error/empty states, real tool activity and actionable approval previews.

Build order: configuration → schema/seed → policy docs/index → domain tools/analytics → agent/state/actions → event simulator → working dashboard → integration/tests → judge audit → demo instructions. Frameworks and deployment infrastructure are excluded to preserve debugging time.

## Phases 19–21 — verification and demonstration

Tests cover all ten capabilities plus finance arithmetic, warden zero case, no eligible room, missing student/room/data, duplicate/full-room assignments, access control, no policy match, malformed tools, priority floors, recurrence, stale observations, facility outage, closure impact, batch conflicts, repeated approval, DB/tool/model failure and notification scoping. Test the live provider separately; never equate mocked transport tests with proven live agent behavior.

Judge audit evaluates genuine model-selected tool calls, database-backed answers, document source retrieval, reproducible decision rules, monitoring, real approved mutations, visible failures, honest simulation labels and UI interactions. Write remaining gaps as MUST FIX / SHOULD FIX / IF TIME REMAINS in `AUDIT.md`.

Demo: show baseline → ask parent about room/fees/policy → administrator closes Maple block → monitor identifies displaced residents and shortage → agent retrieves impact and alternatives → propose relocation → inspect explanations → approve → verify moves/remaining shortage/in-app notices → show updated dashboard and audit trace. Only approved database actions count as executed; external drafts remain unsent.
