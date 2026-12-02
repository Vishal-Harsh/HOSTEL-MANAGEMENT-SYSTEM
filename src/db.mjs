import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, now } from './config.mjs';

export const SCHEMA = `
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS config(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hostels(id TEXT PRIMARY KEY, name TEXT NOT NULL, eligibility TEXT NOT NULL CHECK(eligibility IN('male','female','any')));
CREATE TABLE IF NOT EXISTS blocks(id TEXT PRIMARY KEY, hostel_id TEXT NOT NULL REFERENCES hostels(id), name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'available' CHECK(status IN('available','unavailable')));
CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY, block_id TEXT NOT NULL REFERENCES blocks(id), label TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity>0), floor INTEGER NOT NULL CHECK(floor>=0), type TEXT NOT NULL, accessible INTEGER NOT NULL CHECK(accessible IN(0,1)), quiet INTEGER NOT NULL CHECK(quiet IN(0,1)), status TEXT NOT NULL CHECK(status IN('available','unavailable')), fee INTEGER NOT NULL CHECK(fee>=0));
CREATE TABLE IF NOT EXISTS students(id TEXT PRIMARY KEY, name TEXT NOT NULL, eligibility TEXT NOT NULL CHECK(eligibility IN('male','female')), accessible INTEGER NOT NULL CHECK(accessible IN(0,1)), budget INTEGER NOT NULL CHECK(budget>=0), preferred_hostel TEXT REFERENCES hostels(id), preferred_type TEXT NOT NULL, preferred_floor INTEGER NOT NULL, quiet INTEGER NOT NULL CHECK(quiet IN(0,1)), arrival_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS personas(id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('admin','parent','student')), student_id TEXT REFERENCES students(id), CHECK(role='admin' OR student_id IS NOT NULL));
CREATE TABLE IF NOT EXISTS wardens(id TEXT PRIMARY KEY, block_id TEXT NOT NULL REFERENCES blocks(id), name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL, on_duty INTEGER NOT NULL CHECK(on_duty IN(0,1)));
CREATE TABLE IF NOT EXISTS allocations(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), room_id TEXT NOT NULL REFERENCES rooms(id), created_at TEXT NOT NULL, ended_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_allocations_active_student ON allocations(student_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_allocations_room_active ON allocations(room_id,ended_at);
CREATE TRIGGER IF NOT EXISTS allocation_capacity BEFORE INSERT ON allocations WHEN NEW.ended_at IS NULL BEGIN
 SELECT CASE WHEN (SELECT COUNT(*) FROM allocations WHERE room_id=NEW.room_id AND ended_at IS NULL)>=(SELECT capacity FROM rooms WHERE id=NEW.room_id) THEN RAISE(ABORT,'ROOM_FULL') END;
 SELECT CASE WHEN (SELECT r.status!='available' OR b.status!='available' FROM rooms r JOIN blocks b ON b.id=r.block_id WHERE r.id=NEW.room_id) THEN RAISE(ABORT,'ROOM_UNAVAILABLE') END;
 SELECT CASE WHEN (SELECT s.accessible=1 AND r.accessible=0 FROM students s, rooms r WHERE s.id=NEW.student_id AND r.id=NEW.room_id) THEN RAISE(ABORT,'ACCESSIBILITY_REQUIRED') END;
 SELECT CASE WHEN (SELECT h.eligibility!='any' AND h.eligibility!=s.eligibility FROM students s, rooms r JOIN blocks b ON b.id=r.block_id JOIN hostels h ON h.id=b.hostel_id WHERE s.id=NEW.student_id AND r.id=NEW.room_id) THEN RAISE(ABORT,'INELIGIBLE') END;
 SELECT CASE WHEN (SELECT r.fee>s.budget FROM students s,rooms r WHERE s.id=NEW.student_id AND r.id=NEW.room_id) THEN RAISE(ABORT,'BUDGET_EXCEEDED') END;
END;
CREATE TABLE IF NOT EXISTS charges(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), semester TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>=0), credit INTEGER NOT NULL DEFAULT 0 CHECK(credit>=0 AND credit<=amount), due_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, charge_id INTEGER NOT NULL REFERENCES charges(id), amount INTEGER NOT NULL CHECK(amount>0), recorded_at TEXT NOT NULL, receipt TEXT NOT NULL UNIQUE);
CREATE INDEX IF NOT EXISTS idx_charges_student ON charges(student_id,due_at);
CREATE TABLE IF NOT EXISTS observations(id INTEGER PRIMARY KEY, block_id TEXT NOT NULL REFERENCES blocks(id), kind TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('operational','degraded','unavailable','unknown')), observed_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', UNIQUE(block_id,kind));
CREATE TABLE IF NOT EXISTS complaints(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), room_id TEXT NOT NULL REFERENCES rooms(id), category TEXT NOT NULL, description TEXT NOT NULL, severity INTEGER NOT NULL CHECK(severity BETWEEN 1 AND 4), affected_count INTEGER NOT NULL CHECK(affected_count>=1), status TEXT NOT NULL CHECK(status IN('open','acknowledged','resolved')), created_at TEXT NOT NULL, resolved_at TEXT, source TEXT NOT NULL DEFAULT 'student');
CREATE INDEX IF NOT EXISTS idx_complaints_status_category ON complaints(status,category,created_at);
CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), block_id TEXT NOT NULL REFERENCES blocks(id), category TEXT NOT NULL, rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), comment TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_feedback_category_time ON feedback(category,created_at);
CREATE TABLE IF NOT EXISTS proposals(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, student_id TEXT REFERENCES students(id), created_by TEXT NOT NULL REFERENCES personas(id), reason TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('pending','executed','rejected')), created_at TEXT NOT NULL, executed_at TEXT, result TEXT);
CREATE TABLE IF NOT EXISTS leave_requests(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), departure TEXT NOT NULL, return_date TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('pending','approved','rejected')), guardian_ack INTEGER NOT NULL DEFAULT 0 CHECK(guardian_ack IN(0,1)), created_at TEXT NOT NULL, CHECK(return_date>=departure));
CREATE TABLE IF NOT EXISTS maintenance(id INTEGER PRIMARY KEY, complaint_id INTEGER REFERENCES complaints(id), block_id TEXT NOT NULL REFERENCES blocks(id), description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), title TEXT NOT NULL, body TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel IN('in_app','external_draft')), status TEXT NOT NULL CHECK(status IN('created','draft')), dedupe_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, actor TEXT NOT NULL, summary TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS findings(key TEXT PRIMARY KEY, severity TEXT NOT NULL, title TEXT NOT NULL, block_id TEXT REFERENCES blocks(id), details TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, first_seen TEXT NOT NULL, last_changed TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS agent_runs(id TEXT PRIMARY KEY, persona_id TEXT NOT NULL REFERENCES personas(id), prompt TEXT NOT NULL, status TEXT NOT NULL, answer TEXT, trace TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS policy_chunks(id INTEGER PRIMARY KEY, document TEXT NOT NULL, version TEXT NOT NULL, section TEXT NOT NULL, content TEXT NOT NULL, source TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS policy_fts USING fts5(section,content,content='policy_chunks',content_rowid='id');
CREATE TABLE IF NOT EXISTS portal_tenants(id TEXT PRIMARY KEY, name TEXT NOT NULL, join_code TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK(kind IN('independent','college_hostel')), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','suspended')), currency TEXT NOT NULL DEFAULT 'INR', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS portal_accounts(id TEXT PRIMARY KEY, full_name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS portal_students(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES portal_tenants(id), student_code TEXT NOT NULL, full_name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', room_label TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','inactive')), created_at TEXT NOT NULL, UNIQUE(tenant_id,student_code));
CREATE TABLE IF NOT EXISTS portal_memberships(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES portal_tenants(id), account_id TEXT NOT NULL REFERENCES portal_accounts(id), role TEXT NOT NULL CHECK(role IN('admin','student')), student_record_id TEXT REFERENCES portal_students(id), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('pending','active','suspended')), created_at TEXT NOT NULL, UNIQUE(tenant_id,account_id), CHECK((role='student' AND student_record_id IS NOT NULL) OR (role='admin' AND student_record_id IS NULL)));
CREATE TABLE IF NOT EXISTS portal_otp_challenges(id TEXT PRIMARY KEY, phone TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN('admin_register','student_join','login')), payload TEXT NOT NULL, otp_hash TEXT, expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, consumed_at TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_portal_otp_phone ON portal_otp_challenges(phone,purpose,created_at);
CREATE TABLE IF NOT EXISTS portal_sessions(token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES portal_accounts(id), tenant_id TEXT NOT NULL REFERENCES portal_tenants(id), membership_id TEXT NOT NULL REFERENCES portal_memberships(id), csrf TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_portal_sessions_expiry ON portal_sessions(expires_at);
CREATE TABLE IF NOT EXISTS portal_support(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES portal_tenants(id), student_id TEXT NOT NULL REFERENCES portal_students(id), subject TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','in_progress','resolved')), resolution TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_portal_support_tenant ON portal_support(tenant_id,updated_at);
CREATE TABLE IF NOT EXISTS portal_admissions(
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES portal_tenants(id), full_name TEXT NOT NULL,
  phone TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending'
  CHECK(status IN('pending','approved','declined')), student_id TEXT REFERENCES portal_students(id), created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_admissions_pending ON portal_admissions(tenant_id,phone) WHERE status='pending';
CREATE TABLE IF NOT EXISTS portal_attendance(
  tenant_id TEXT NOT NULL REFERENCES portal_tenants(id), student_id TEXT NOT NULL REFERENCES portal_students(id),
  day TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('present','absent','on_leave')),
  recorded_by TEXT NOT NULL REFERENCES portal_accounts(id), updated_at TEXT NOT NULL, PRIMARY KEY(tenant_id,student_id,day));
CREATE TABLE IF NOT EXISTS portal_facilities(
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES portal_tenants(id), name TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN('available','limited','unavailable')), note TEXT NOT NULL,
  checked_at TEXT NOT NULL, UNIQUE(tenant_id,name COLLATE NOCASE));
CREATE TABLE IF NOT EXISTS portal_fees(
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES portal_tenants(id), student_id TEXT NOT NULL REFERENCES portal_students(id),
  title TEXT NOT NULL, amount_paise INTEGER NOT NULL CHECK(amount_paise>0), due_on TEXT NOT NULL,
  receipt_ref TEXT, paid_at TEXT, created_at TEXT NOT NULL, UNIQUE(tenant_id,receipt_ref));
CREATE TABLE IF NOT EXISTS portal_upi_checkouts(
  id TEXT PRIMARY KEY, fee_id TEXT NOT NULL REFERENCES portal_fees(id), tenant_id TEXT NOT NULL REFERENCES portal_tenants(id),
  merchant_id TEXT NOT NULL, provider_qr_id TEXT UNIQUE, image_url TEXT, amount_paise INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN('creating','active','closed','credited')),
  payment_id TEXT UNIQUE, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_upi_in_progress ON portal_upi_checkouts(fee_id) WHERE status IN('creating','active');
`;

export function createDatabase(filename = path.join(ROOT, 'data', 'haven.sqlite'), { demo = true } = {}) {
  if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;');
  db.exec(SCHEMA);
  if (!demo) return db;
  if (!db.prepare('SELECT COUNT(*) n FROM hostels').get().n) seed(db);
  const parentLeaveProposals=db.prepare(`SELECT p.id,p.payload FROM proposals p JOIN personas u ON u.id=p.created_by WHERE p.kind='leave' AND p.status='pending' AND u.role='parent'`).all();
  for(const proposal of parentLeaveProposals) {
    try {
      const payload=JSON.parse(proposal.payload);
      if(!payload.leave_request_id) continue;
      db.prepare('UPDATE leave_requests SET guardian_ack=1 WHERE id=? AND student_id=?').run(payload.leave_request_id,payload.student_id);
      payload.requires_guardian_ack=false;
      payload.guardian_ack_recorded_by_parent=true;
      payload.summary=`Leave for ${payload.student_id}: ${payload.departure} to ${payload.return_date}. Parent acknowledgement recorded; warden approval required.`;
      db.prepare('UPDATE proposals SET payload=? WHERE id=?').run(JSON.stringify(payload),proposal.id);
    } catch { /* Ignore malformed legacy proposal data rather than blocking app startup. */ }
  }
  return db;
}
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
export function event(db, kind, actor, summary, data = {}) {
  return Number(db.prepare('INSERT INTO events(kind,actor,summary,data,created_at) VALUES(?,?,?,?,?)').run(kind, actor, summary, JSON.stringify(data), now()).lastInsertRowid);
}
export function settings(db) { return Object.fromEntries(db.prepare('SELECT * FROM config').all().map(x => [x.key, JSON.parse(x.value)])); }
export function indexPolicies(db) {
  db.exec('DELETE FROM policy_chunks;');
  const file = path.join(ROOT, 'policies', 'handbook.md');
  const contents = fs.readFileSync(file, 'utf8');
  for (const section of contents.split(/^## /m).slice(1)) {
    const cut = section.indexOf('\n');
    db.prepare('INSERT INTO policy_chunks(document,version,section,content,source) VALUES(?,?,?,?,?)').run('Haven demonstration handbook', '1.0', section.slice(0, cut).trim(), section.slice(cut).trim(), 'policies/handbook.md');
  }
  db.exec("INSERT INTO policy_fts(policy_fts) VALUES('rebuild')");
}

export function seed(db) {
  transaction(db, () => {
    const config = { high_occupancy: 85, critical_occupancy: 95, observation_stale_hours: 24, recurring_window_days: 14, recurring_min_count: 3, priority_weights: { waiting: 0.45, impact: 0.25, safety: 0.15, recurrence: 0.1, essential: 0.05 }, room_weights: { hostel: 35, type: 20, floor: 20, quiet: 15, affordability: 10 }, semester: 'Autumn 2026', currency: 'INR', sample_data: true, scenario_active: false };
    for (const [k,v] of Object.entries(config)) db.prepare('INSERT INTO config VALUES(?,?)').run(k, JSON.stringify(v));
    for (const row of [['H1','North Residence','male'],['H2','South Residence','female'],['H3','Vista Residence','any']]) db.prepare('INSERT INTO hostels VALUES(?,?,?)').run(...row);
    for (const row of [['A','H1','Cedar'],['B','H1','Maple'],['C','H2','Willow'],['D','H3','Ash']]) db.prepare('INSERT INTO blocks(id,hostel_id,name) VALUES(?,?,?)').run(...row);
    const occupancy = { B: [4,4,4,4,3,3,4,2], A: [4,4,4,3,4,2,3,2], C: [4,4,4,3,4,3,3,3], D: [3,2,2,2,2,2] };
    const ago = (days, hours = 0) => new Date(Date.now() - days*86400000 - hours*3600000).toISOString();
    const later = days => new Date(Date.now()+days*86400000).toISOString().slice(0,10);
    let serial = 0;
    const firstNames = ['Nikhil','Arjun','Dev','Rohan','Ishan','Aarav','Kabir','Neel','Vihaan','Aditya','Samar','Krish'];
    const femaleNames = ['Ananya','Meera','Riya','Isha','Diya','Tara','Nisha','Aditi','Sana','Maya','Kavya','Sia'];
    const surnames = ['Sharma','Rao','Patel','Nair','Singh','Das','Shah','Iyer'];
    for (const [block, counts] of Object.entries(occupancy)) {
      for (let i=0;i<counts.length;i++) {
        const rid = `${block}${101+i}`;
        const floor = Math.floor(i/2);
        const fee = (block==='D' ? 21000 : block==='C' ? 18000 : 16000)*100;
        db.prepare('INSERT INTO rooms VALUES(?,?,?,?,?,?,?,?,?,?)').run(rid,block,rid,4,floor,'Shared · 4 beds',i===0?1:0,i%2===0?1:0,'available',fee);
        for (let j=0;j<counts[i];j++) {
          const n = serial++;
          const sid = `S${String(serial).padStart(3,'0')}`;
          const female = block==='C' || (block==='D' && j===0 && i>1);
          const name = serial===1 ? 'Demo Student' : `${(female?femaleNames:firstNames)[n%12]} ${surnames[Math.floor(n/12)%8]}`;
          db.prepare('INSERT INTO students VALUES(?,?,?,?,?,?,?,?,?,?)').run(sid,name,female?'female':'male',serial===1?1:0,24000*100,serial===1?'H3':block==='C'?'H2':'H1','Shared · 4 beds',serial===1?0:i%2,1,ago(30+n/100));
          db.prepare('INSERT INTO allocations(student_id,room_id,created_at) VALUES(?,?,?)').run(sid,rid,ago(25));
          for (const [category,amount,due,paid] of [['Hostel',fee,later(-3),Math.floor(fee*.6)],['Mess',1200000,later(7),600000]]) {
            const charge=Number(db.prepare('INSERT INTO charges(student_id,semester,category,amount,due_at) VALUES(?,?,?,?,?)').run(sid,'Autumn 2026',category,amount,due).lastInsertRowid);
            db.prepare('INSERT INTO payments(charge_id,amount,recorded_at,receipt) VALUES(?,?,?,?)').run(charge,paid,ago(20),`DEMO-${charge}`);
          }
        }
      }
    }
    for (const row of [['admin','Aditi Menon','admin',null],['parent','Harsh','parent','S001'],['student','Demo Student','student','S001'],['parent2','Guardian of S002','parent','S002']]) db.prepare('INSERT INTO personas VALUES(?,?,?,?)').run(...row);
    for (const [id,block,name,duty] of [['W1','A','Dr. Meera Rao',1],['W2','B','Prof. Vikram Nair',1],['W3','C','Dr. Kavya Iyer',1],['W4','D','Ms. Tara Sen',1],['W5','B','Mr. Dev Kapoor',0]]) db.prepare('INSERT INTO wardens VALUES(?,?,?,?,?,?)').run(id,block,name,`Demo extension 20${id.slice(1)}`,`${id.toLowerCase()}@haven.example`,duty);
    for (const block of ['A','B','C','D']) for (const kind of ['wifi','water','electricity','laundry','study_room','cctv','guards','entry_checks']) {
      const degraded = (block==='B' && kind==='wifi') || (block==='A' && kind==='laundry');
      db.prepare('INSERT INTO observations(block_id,kind,status,observed_at,note) VALUES(?,?,?,?,?)').run(block,kind,degraded?'degraded':'operational',ago(0,.15),degraded?'Intermittent service reported; inspection pending.':'Recorded staff check — demonstration observation.');
    }
    const complaint = (student,room,category,description,severity,affected,days,hours=0) => db.prepare('INSERT INTO complaints(student_id,room_id,category,description,severity,affected_count,status,created_at) VALUES(?,?,?,?,?,?,?,?)').run(student,room,category,description,severity,affected,'open',ago(days,hours));
    complaint('S001','B101','water','Water pressure drops in the morning. Accessible bathroom affected.',3,4,1,2);
    complaint('S005','B102','water','Repeated loss of water pressure during morning hours.',3,4,4);
    complaint('S009','B103','water','Water supply interrupted again today.',3,4,0,5);
    complaint('S001','B101','wifi','Wi-Fi disconnects during evening study sessions.',2,4,2);
    complaint('S005','B102','wifi','Frequent Wi-Fi connection failures after 8 PM.',2,4,5);
    complaint('S009','B103','wifi','Internet remains unreliable near the study area.',2,4,1);
    complaint('S029','A101','maintenance','Desk light flickers; replacement requested.',1,1,3);
    complaint('S033','A102','laundry','Laundry cycle stops before finishing.',2,4,2);
    complaint('S001','B101','food','Dinner quality has declined this week.',2,1,1);
    complaint('S005','B102','food','Repeated reports of cold meals at dinner.',2,1,2);
    complaint('S009','B103','food','Meals have been inconsistent this week.',2,1,3);
    for (let i=0;i<24;i++) {
      const sid = `S${String(1+i).padStart(3,'0')}`;
      db.prepare('INSERT INTO feedback(student_id,block_id,category,rating,comment,created_at) VALUES(?,?,?,?,?,?)').run(sid,'B','food',i<16?2:4,i<16?'Food quality and temperature need improvement.':'Meal was satisfactory.',ago(i%6,.4));
      db.prepare('INSERT INTO feedback(student_id,block_id,category,rating,comment,created_at) VALUES(?,?,?,?,?,?)').run(sid,'B','food',i<5?2:4,i<5?'Could be improved.':'Satisfactory meal.',ago(7+i%6,.4));
    }
    indexPolicies(db);
    event(db,'initialized','system','Demonstration campus initialized: 95 allocated residents across 120 beds.',{sample:true});
  });
}
