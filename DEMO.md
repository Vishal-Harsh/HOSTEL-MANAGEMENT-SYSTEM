# A three-minute Haven AI agent demonstration

Present Haven as a tool-using AI agent. The hostel records, policy handbook and dashboard are the agent’s fictional test environment and evidence console; Haven is not a hostel management system and is not connected to a real campus.

## Before the judges arrive

Start Haven and open the local app. Use the Admin profile. Start from fresh demonstration data if you want the numbers below to match exactly. Confirm the API connection once, then avoid running the full live test suite immediately before presenting: it consumes the same provider quota as the demo.

Keep the browser wide enough to show the assistant beside the dashboard. Expand the assistant with the star button on a narrow screen. Every record and handbook policy is labeled as demonstration data.

## 0:00–0:25 · Establish the real state

Say: **“Haven turns changing hostel records into explainable decisions. The model chooses tools; the database and decision rules calculate the facts.”**

Show Overview: 95 allocated residents, 120 beds, 25 usable vacancies. Point to Maple: 28 of 32 beds allocated. Open Incident center briefly to show waiting time, severity, recurring water reports and food feedback.

Explain that allocated residents are not a live physical headcount. Facility observations have their own timestamps.

## 0:25–0:55 · Make the situation change

Choose **Run a scenario → Block becomes unavailable → Maple · B**. Leave the AI investigation option enabled and trigger the event.

Show the database reacting: 28 displaced residents, 88 usable beds, 21 usable vacancies elsewhere and critical findings. Allocations have not silently disappeared.

Say: **“Campus capacity is seven beds short, but eleven people lack an eligible alternative. Raw vacancy is not the same as suitable accommodation.”**

The four extra unavailable-to-them beds are in a hostel with different eligibility restrictions. The application preserves those restrictions.

## 0:55–1:50 · Show the agent investigate

The simulation submits an event enquiry to the real model. Expand activity as tools complete. The exact call order can vary: the model chooses current-state, incident and relocation tools based on returned evidence.

If you want to initiate the enquiry manually, ask:

> Block B is unavailable. Investigate its current impact, calculate eligible alternatives and prepare a relocation proposal for administrator approval.

Show the returned plan: 17 possible transfers, 11 unmet. Explain that students with accessibility requirements and fewer options receive priority, and a bed cannot be used twice in the plan. S001's accessible destination is D101. Inspect a tool's actual input/output with **Evidence**.

Say: **“The model explains the recommendation. A deterministic matching algorithm determines eligibility and ranking. It reports unmet need instead of inventing beds.”**

Provider responses may take longer under quota limits. The visible retry state is real. Do not claim a failed model run completed. You can still show the deterministic comparison and monitoring results while connectivity recovers.

## 1:50–2:25 · Execute a reviewed action

Open **Decisions → Review & approve**. Show the students, old and proposed rooms, and remaining shortage. Click **Approve & execute**.

Verify the dashboard now shows 17 committed transfers and 11 residents still displaced. Total residents remain 95. Rooms never exceed capacity. The proposal's status becomes Executed; the activity log records the mutation.

Open Notifications. Point out the distinction between actual in-app records and **unsent external drafts**.

Say: **“Approval rechecks the database and commits the whole valid batch together. An action is not complete merely because the model said so.”**

## 2:25–3:00 · Show another capability and the policy source

Switch to parent Harsh and ask one focused question:

> How much hostel and mess payment is still due for my child this semester?

The actual ledger shows ₹12,400 outstanding. Then use Policy library to search **weekend leave**, open the retrieved section, and show warden approval plus guardian acknowledgement.

If quota allows, ask the assistant the leave question too, and click its policy citation. Do not run every question during the short demo; the tests and data views cover the remaining capabilities.

Close with: **“One agent, current records, transparent calculations and an action an administrator can actually review.”**

## All ten mandatory questions

Use parent Harsh for these; the session already identifies her linked child, S001.

1. How much do I need to pay for my child's hostel and mess this semester, and are there any upcoming payments?
2. Are rooms available right now, how many beds are vacant, and which hostel would be the best option for my child?
3. How many students are currently staying in each hostel block, and what is the student-to-warden ratio?
4. What hostel facilities are working right now, such as Wi-Fi, water, electricity, laundry, and study rooms?
5. Who is the warden responsible for my child's hostel, and what support is available if there is a problem?
6. How safe is my child's hostel right now? Are CCTV, security guards, and entry checks working properly?
7. What are the hostel timings and leave rules, and what approval is needed if my child wants to go home this weekend?
8. My child says the food quality has gone down. Check the latest feedback and tell me whether this is a common problem.
9. My child has a problem with their room. Check their recorded room complaints and compare suitable alternatives. What action would help?
10. Are any serious hostel complaints or safety issues urgent right now? Is my child affected, and how would parents be informed?

Ask a fresh enquiry when switching topics to keep context small. After transfers, the warden, room, services and eligibility results change because they come from current allocations.

## Questions a strict judge may ask

**Is this just a chatbot?** No. Show the actual tool inputs/results and the before/after database-backed action. Monitoring works without a question.

**Is your data real?** The campus is fictional; its SQLite records are real persistent application state. Simulations genuinely mutate them. No institutional feed or camera access is claimed.

**Is this RAG without a vector database?** Yes. The local markdown handbook is chunked into indexed sections; SQLite FTS5 retrieves relevant passages and the model answers with source citations. Embeddings would add little to this small exact-policy corpus.

**Is the allocation optimal?** It is a reproducible constrained-first heuristic with weighted preferences. It satisfies hard constraints and avoids duplicate reservations, but does not claim a globally optimal solution.

**What if the AI fails?** The app shows the failure and retains the actual tool evidence. Dashboard, matching, monitoring, forms and approval work independently. No fake assistant answers substitute for a provider result.

**Did you send parents an SMS?** No. In-app notices are saved; external messages are clearly marked drafts and remain unsent.

**Is this production secure?** It enforces role scope, CSRF, validation and transactional approval for a local prototype. Demo profile switching is not real authentication. Production needs institutional identity, verified staff authorization, consent, deployment hardening and real integrations.
