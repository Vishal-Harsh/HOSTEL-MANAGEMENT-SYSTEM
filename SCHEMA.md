# SQLite data dictionary

Generated from the actual implemented schema. Monetary amounts are integer paise (INR ×100); dates use ISO 8601. Boolean flags are constrained integers. All listed operational tables are persistent in data/haven.sqlite.

## agent_runs

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | TEXT | Yes | Yes |  |  |
| persona_id | TEXT | Yes |  |  | personas.id |
| prompt | TEXT | Yes |  |  |  |
| status | TEXT | Yes |  |  |  |
| answer | TEXT | No |  |  |  |
| trace | TEXT | Yes |  |  |  |
| created_at | TEXT | Yes |  |  |  |

```sql
CREATE TABLE agent_runs(id TEXT PRIMARY KEY, persona_id TEXT NOT NULL REFERENCES personas(id), prompt TEXT NOT NULL, status TEXT NOT NULL, answer TEXT, trace TEXT NOT NULL, created_at TEXT NOT NULL);
```

## allocations

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| student_id | TEXT | Yes |  |  | students.id |
| room_id | TEXT | Yes |  |  | rooms.id |
| created_at | TEXT | Yes |  |  |  |
| ended_at | TEXT | No |  |  |  |

```sql
CREATE TABLE allocations(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), room_id TEXT NOT NULL REFERENCES rooms(id), created_at TEXT NOT NULL, ended_at TEXT);
```

## blocks

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | TEXT | Yes | Yes |  |  |
| hostel_id | TEXT | Yes |  |  | hostels.id |
| name | TEXT | Yes |  |  |  |
| status | TEXT | Yes |  | 'available' |  |

```sql
CREATE TABLE blocks(id TEXT PRIMARY KEY, hostel_id TEXT NOT NULL REFERENCES hostels(id), name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'available' CHECK(status IN('available','unavailable')));
```

## charges

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| student_id | TEXT | Yes |  |  | students.id |
| semester | TEXT | Yes |  |  |  |
| category | TEXT | Yes |  |  |  |
| amount | INTEGER | Yes |  |  |  |
| credit | INTEGER | Yes |  | 0 |  |
| due_at | TEXT | Yes |  |  |  |

```sql
CREATE TABLE charges(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), semester TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>=0), credit INTEGER NOT NULL DEFAULT 0 CHECK(credit>=0 AND credit<=amount), due_at TEXT NOT NULL);
```

## complaints

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| student_id | TEXT | Yes |  |  | students.id |
| room_id | TEXT | Yes |  |  | rooms.id |
| category | TEXT | Yes |  |  |  |
| description | TEXT | Yes |  |  |  |
| severity | INTEGER | Yes |  |  |  |
| affected_count | INTEGER | Yes |  |  |  |
| status | TEXT | Yes |  |  |  |
| created_at | TEXT | Yes |  |  |  |
| resolved_at | TEXT | No |  |  |  |
| source | TEXT | Yes |  | 'student' |  |

```sql
CREATE TABLE complaints(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), room_id TEXT NOT NULL REFERENCES rooms(id), category TEXT NOT NULL, description TEXT NOT NULL, severity INTEGER NOT NULL CHECK(severity BETWEEN 1 AND 4), affected_count INTEGER NOT NULL CHECK(affected_count>=1), status TEXT NOT NULL CHECK(status IN('open','acknowledged','resolved')), created_at TEXT NOT NULL, resolved_at TEXT, source TEXT NOT NULL DEFAULT 'student');
```

## config

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| key | TEXT | Yes | Yes |  |  |
| value | TEXT | Yes |  |  |  |

```sql
CREATE TABLE config(key TEXT PRIMARY KEY, value TEXT NOT NULL);
```

## events

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| kind | TEXT | Yes |  |  |  |
| actor | TEXT | Yes |  |  |  |
| summary | TEXT | Yes |  |  |  |
| data | TEXT | Yes |  |  |  |
| created_at | TEXT | Yes |  |  |  |

```sql
CREATE TABLE events(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, actor TEXT NOT NULL, summary TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL);
```

## feedback

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| student_id | TEXT | Yes |  |  | students.id |
| block_id | TEXT | Yes |  |  | blocks.id |
| category | TEXT | Yes |  |  |  |
| rating | INTEGER | Yes |  |  |  |
| comment | TEXT | Yes |  |  |  |
| created_at | TEXT | Yes |  |  |  |

```sql
CREATE TABLE feedback(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), block_id TEXT NOT NULL REFERENCES blocks(id), category TEXT NOT NULL, rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), comment TEXT NOT NULL, created_at TEXT NOT NULL);
```

## findings

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| key | TEXT | Yes | Yes |  |  |
| severity | TEXT | Yes |  |  |  |
| title | TEXT | Yes |  |  |  |
| block_id | TEXT | No |  |  | blocks.id |
| details | TEXT | Yes |  |  |  |
| active | INTEGER | Yes |  | 1 |  |
| first_seen | TEXT | Yes |  |  |  |
| last_changed | TEXT | Yes |  |  |  |

```sql
CREATE TABLE findings(key TEXT PRIMARY KEY, severity TEXT NOT NULL, title TEXT NOT NULL, block_id TEXT REFERENCES blocks(id), details TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, first_seen TEXT NOT NULL, last_changed TEXT NOT NULL);
```

## hostels

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | TEXT | Yes | Yes |  |  |
| name | TEXT | Yes |  |  |  |
| eligibility | TEXT | Yes |  |  |  |

```sql
CREATE TABLE hostels(id TEXT PRIMARY KEY, name TEXT NOT NULL, eligibility TEXT NOT NULL CHECK(eligibility IN('male','female','any')));
```

## leave_requests

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| student_id | TEXT | Yes |  |  | students.id |
| departure | TEXT | Yes |  |  |  |
| return_date | TEXT | Yes |  |  |  |
| reason | TEXT | Yes |  |  |  |
| status | TEXT | Yes |  |  |  |
| guardian_ack | INTEGER | Yes |  | 0 |  |
| created_at | TEXT | Yes |  |  |  |

```sql
CREATE TABLE leave_requests(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), departure TEXT NOT NULL, return_date TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('pending','approved','rejected')), guardian_ack INTEGER NOT NULL DEFAULT 0 CHECK(guardian_ack IN(0,1)), created_at TEXT NOT NULL, CHECK(return_date>=departure));
```

## maintenance

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| complaint_id | INTEGER | No |  |  | complaints.id |
| block_id | TEXT | Yes |  |  | blocks.id |
| description | TEXT | Yes |  |  |  |
| status | TEXT | Yes |  | 'requested' |  |
| created_at | TEXT | Yes |  |  |  |

```sql
CREATE TABLE maintenance(id INTEGER PRIMARY KEY, complaint_id INTEGER REFERENCES complaints(id), block_id TEXT NOT NULL REFERENCES blocks(id), description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested', created_at TEXT NOT NULL);
```

## notifications

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| student_id | TEXT | Yes |  |  | students.id |
| title | TEXT | Yes |  |  |  |
| body | TEXT | Yes |  |  |  |
| channel | TEXT | Yes |  |  |  |
| status | TEXT | Yes |  |  |  |
| dedupe_key | TEXT | Yes |  |  |  |
| created_at | TEXT | Yes |  |  |  |

```sql
CREATE TABLE notifications(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), title TEXT NOT NULL, body TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel IN('in_app','external_draft')), status TEXT NOT NULL CHECK(status IN('created','draft')), dedupe_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
```

## observations

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| block_id | TEXT | Yes |  |  | blocks.id |
| kind | TEXT | Yes |  |  |  |
| status | TEXT | Yes |  |  |  |
| observed_at | TEXT | Yes |  |  |  |
| note | TEXT | Yes |  | '' |  |

```sql
CREATE TABLE observations(id INTEGER PRIMARY KEY, block_id TEXT NOT NULL REFERENCES blocks(id), kind TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('operational','degraded','unavailable','unknown')), observed_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', UNIQUE(block_id,kind));
```

## payments

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| charge_id | INTEGER | Yes |  |  | charges.id |
| amount | INTEGER | Yes |  |  |  |
| recorded_at | TEXT | Yes |  |  |  |
| receipt | TEXT | Yes |  |  |  |

```sql
CREATE TABLE payments(id INTEGER PRIMARY KEY, charge_id INTEGER NOT NULL REFERENCES charges(id), amount INTEGER NOT NULL CHECK(amount>0), recorded_at TEXT NOT NULL, receipt TEXT NOT NULL UNIQUE);
```

## personas

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | TEXT | Yes | Yes |  |  |
| name | TEXT | Yes |  |  |  |
| role | TEXT | Yes |  |  |  |
| student_id | TEXT | No |  |  | students.id |

```sql
CREATE TABLE personas(id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('admin','parent','student')), student_id TEXT REFERENCES students(id), CHECK(role='admin' OR student_id IS NOT NULL));
```

## policy_chunks

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| document | TEXT | Yes |  |  |  |
| version | TEXT | Yes |  |  |  |
| section | TEXT | Yes |  |  |  |
| content | TEXT | Yes |  |  |  |
| source | TEXT | Yes |  |  |  |

```sql
CREATE TABLE policy_chunks(id INTEGER PRIMARY KEY, document TEXT NOT NULL, version TEXT NOT NULL, section TEXT NOT NULL, content TEXT NOT NULL, source TEXT NOT NULL);
```

## proposals

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | INTEGER | Yes | Yes |  |  |
| kind | TEXT | Yes |  |  |  |
| student_id | TEXT | No |  |  | students.id |
| created_by | TEXT | Yes |  |  | personas.id |
| reason | TEXT | Yes |  |  |  |
| payload | TEXT | Yes |  |  |  |
| status | TEXT | Yes |  |  |  |
| created_at | TEXT | Yes |  |  |  |
| executed_at | TEXT | No |  |  |  |
| result | TEXT | No |  |  |  |

```sql
CREATE TABLE proposals(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, student_id TEXT REFERENCES students(id), created_by TEXT NOT NULL REFERENCES personas(id), reason TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('pending','executed','rejected')), created_at TEXT NOT NULL, executed_at TEXT, result TEXT);
```

## rooms

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | TEXT | Yes | Yes |  |  |
| block_id | TEXT | Yes |  |  | blocks.id |
| label | TEXT | Yes |  |  |  |
| capacity | INTEGER | Yes |  |  |  |
| floor | INTEGER | Yes |  |  |  |
| type | TEXT | Yes |  |  |  |
| accessible | INTEGER | Yes |  |  |  |
| quiet | INTEGER | Yes |  |  |  |
| status | TEXT | Yes |  |  |  |
| fee | INTEGER | Yes |  |  |  |

```sql
CREATE TABLE rooms(id TEXT PRIMARY KEY, block_id TEXT NOT NULL REFERENCES blocks(id), label TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity>0), floor INTEGER NOT NULL CHECK(floor>=0), type TEXT NOT NULL, accessible INTEGER NOT NULL CHECK(accessible IN(0,1)), quiet INTEGER NOT NULL CHECK(quiet IN(0,1)), status TEXT NOT NULL CHECK(status IN('available','unavailable')), fee INTEGER NOT NULL CHECK(fee>=0));
```

## students

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | TEXT | Yes | Yes |  |  |
| name | TEXT | Yes |  |  |  |
| eligibility | TEXT | Yes |  |  |  |
| accessible | INTEGER | Yes |  |  |  |
| budget | INTEGER | Yes |  |  |  |
| preferred_hostel | TEXT | No |  |  | hostels.id |
| preferred_type | TEXT | Yes |  |  |  |
| preferred_floor | INTEGER | Yes |  |  |  |
| quiet | INTEGER | Yes |  |  |  |
| arrival_at | TEXT | Yes |  |  |  |

```sql
CREATE TABLE students(id TEXT PRIMARY KEY, name TEXT NOT NULL, eligibility TEXT NOT NULL CHECK(eligibility IN('male','female')), accessible INTEGER NOT NULL CHECK(accessible IN(0,1)), budget INTEGER NOT NULL CHECK(budget>=0), preferred_hostel TEXT REFERENCES hostels(id), preferred_type TEXT NOT NULL, preferred_floor INTEGER NOT NULL, quiet INTEGER NOT NULL CHECK(quiet IN(0,1)), arrival_at TEXT NOT NULL);
```

## wardens

| Column | Type | Required | Primary key | Default | Reference |
|---|---|---|---|---|---|
| id | TEXT | Yes | Yes |  |  |
| block_id | TEXT | Yes |  |  | blocks.id |
| name | TEXT | Yes |  |  |  |
| phone | TEXT | Yes |  |  |  |
| email | TEXT | Yes |  |  |  |
| on_duty | INTEGER | Yes |  |  |  |

```sql
CREATE TABLE wardens(id TEXT PRIMARY KEY, block_id TEXT NOT NULL REFERENCES blocks(id), name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL, on_duty INTEGER NOT NULL CHECK(on_duty IN(0,1)));
```

## Cross-table constraints and indexes

```sql
CREATE UNIQUE INDEX idx_allocations_active_student ON allocations(student_id) WHERE ended_at IS NULL;
CREATE INDEX idx_allocations_room_active ON allocations(room_id,ended_at);
CREATE TRIGGER allocation_capacity BEFORE INSERT ON allocations WHEN NEW.ended_at IS NULL BEGIN
 SELECT CASE WHEN (SELECT COUNT(*) FROM allocations WHERE room_id=NEW.room_id AND ended_at IS NULL)>=(SELECT capacity FROM rooms WHERE id=NEW.room_id) THEN RAISE(ABORT,'ROOM_FULL') END;
 SELECT CASE WHEN (SELECT r.status!='available' OR b.status!='available' FROM rooms r JOIN blocks b ON b.id=r.block_id WHERE r.id=NEW.room_id) THEN RAISE(ABORT,'ROOM_UNAVAILABLE') END;
 SELECT CASE WHEN (SELECT s.accessible=1 AND r.accessible=0 FROM students s, rooms r WHERE s.id=NEW.student_id AND r.id=NEW.room_id) THEN RAISE(ABORT,'ACCESSIBILITY_REQUIRED') END;
 SELECT CASE WHEN (SELECT h.eligibility!='any' AND h.eligibility!=s.eligibility FROM students s, rooms r JOIN blocks b ON b.id=r.block_id JOIN hostels h ON h.id=b.hostel_id WHERE s.id=NEW.student_id AND r.id=NEW.room_id) THEN RAISE(ABORT,'INELIGIBLE') END;
 SELECT CASE WHEN (SELECT r.fee>s.budget FROM students s,rooms r WHERE s.id=NEW.student_id AND r.id=NEW.room_id) THEN RAISE(ABORT,'BUDGET_EXCEEDED') END;
END;
CREATE INDEX idx_charges_student ON charges(student_id,due_at);
CREATE INDEX idx_complaints_status_category ON complaints(status,category,created_at);
CREATE INDEX idx_feedback_category_time ON feedback(category,created_at);
```

## Document retrieval

policy_fts is a SQLite FTS5 virtual table over policy_chunks.section and policy_chunks.content. The index is rebuilt from policies/handbook.md. It stores lexical search terms, not embeddings.
