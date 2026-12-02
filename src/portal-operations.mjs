import { randomUUID } from 'node:crypto';
import { AppError, now } from './config.mjs';
import { transaction } from './db.mjs';

const clean = value => typeof value === 'string' ? value.trim() : '';
function field(value, name, max, required = true) {
  const result = clean(value);
  if ((required && !result) || result.length > max) throw new AppError('INVALID_INPUT', `Enter a valid ${name} (up to ${max} characters).`);
  return result;
}
function choice(value, options) {
  if (!options.includes(value)) throw new AppError('INVALID_INPUT', 'Choose a valid status.');
  return value;
}
function date(value) {
  const day = clean(value);
  const time = Date.parse(day);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== day) {
    throw new AppError('INVALID_INPUT', 'Choose a valid date.');
  }
  return day;
}

function parseRosterCsv(csv) {
  const input = csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!input.trim() || input.length > 12000) throw new AppError('INVALID_CSV', 'Choose a CSV file smaller than 12 KB.');
  const rows = [];
  let row = [], cell = '', quoted = false, closed = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (input[i + 1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (char === ',' || char === '\n') {
      row.push(cell.trim());
      cell = '';
      closed = false;
      if (char === '\n') { if (row.some(Boolean)) rows.push(row); row = []; }
    } else if (char === '"' && !cell && !closed) quoted = true;
    else if (closed || char === '"') throw new AppError('INVALID_CSV', 'Check the quotation marks in your CSV file.');
    else cell += char;
  }
  if (quoted) throw new AppError('INVALID_CSV', 'A quoted CSV field is missing its closing quote.');
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  const headers = (rows.shift() || []).map(value => value.toLowerCase());
  const required = ['full_name', 'student_code', 'phone'];
  const allowed = [...required, 'room_label', 'email'];
  if (!required.every(name => headers.includes(name)) || !headers.every(name => allowed.includes(name)) || new Set(headers).size !== headers.length) {
    throw new AppError('INVALID_CSV', 'Use column names full_name, student_code, and phone. Optional columns are room_label and email.');
  }
  if (!rows.length || rows.length > 100) throw new AppError('INVALID_CSV', 'Include between 1 and 100 student rows.');
  return rows.map((cells, index) => {
    if (cells.length !== headers.length) throw new AppError('INVALID_CSV', `Student row ${index + 1} has the wrong number of columns.`);
    return Object.fromEntries(headers.map((header, i) => [header, cells[i]]));
  });
}

export function createPortalOperations(db, portal) {
  function context(session, admin = false) {
    const me = portal.profile(session);
    if (!me) throw new AppError('UNAUTHORIZED', 'Sign in to your hostel first.', 401);
    if (admin && me.role !== 'admin') throw new AppError('FORBIDDEN', 'Only hostel admins can make this change.', 403);
    return me;
  }
  function rosterStudent(me, id) {
    const student = db.prepare("SELECT id FROM portal_students WHERE tenant_id=? AND id=? AND status='active'").get(me.tenant_id, field(id, 'student', 64));
    if (!student) throw new AppError('NOT_FOUND', 'Student not found.', 404);
    return student.id;
  }
  function dashboard(session) {
    const me = context(session);
    const admin = me.role === 'admin', tenant = me.tenant_id;
    const filter = admin ? '' : ' AND r.student_id=?';
    const scope = admin ? [tenant] : [tenant, me.student_id];
    const attendance = db.prepare(`SELECT r.day,r.status,s.full_name,s.student_code
      FROM portal_attendance r JOIN portal_students s ON s.id=r.student_id AND s.tenant_id=r.tenant_id
      WHERE r.tenant_id=?${filter} ORDER BY r.day DESC,s.full_name LIMIT 100`).all(...scope);
    const fees = db.prepare(`SELECT r.id,r.title,r.amount_paise,r.due_on,r.paid_at,r.receipt_ref,s.full_name,s.student_code
      FROM portal_fees r JOIN portal_students s ON s.id=r.student_id AND s.tenant_id=r.tenant_id
      WHERE r.tenant_id=?${filter} ORDER BY r.paid_at IS NOT NULL,r.due_on,r.created_at`).all(...scope);
    return {
      attendance, fees,
      facilities: db.prepare('SELECT name,status,note,checked_at FROM portal_facilities WHERE tenant_id=? ORDER BY name').all(tenant),
      admissions: admin ? db.prepare('SELECT id,full_name,phone,note,status,created_at FROM portal_admissions WHERE tenant_id=? ORDER BY created_at DESC').all(tenant) : [],
      students: admin ? db.prepare("SELECT id,full_name,student_code FROM portal_students WHERE tenant_id=? AND status='active' ORDER BY full_name").all(tenant) : []
    };
  }
  function apply(body) {
    const hostelName = field(body.hostel_name, 'hostel name', 100);
    const hostels = db.prepare("SELECT id FROM portal_tenants WHERE name=? COLLATE NOCASE AND status='active' LIMIT 2").all(hostelName);
    if (!hostels.length) throw new AppError('NOT_FOUND', 'Enter the full name of your hostel as registered with Haven.', 404);
    if (hostels.length > 1) throw new AppError('AMBIGUOUS_HOSTEL', 'More than one hostel has this name. Contact your hostel to apply.', 409);
    const [hostel] = hostels;
    const name = field(body.full_name, 'name', 100);
    const phone = field(body.phone, 'phone number', 32).replace(/[\s()-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new AppError('INVALID_INPUT', 'Include the country code in your phone number.');
    const note = field(body.note, 'note', 600, false);
    try {
      db.prepare('INSERT INTO portal_admissions(id,tenant_id,full_name,phone,note,created_at) VALUES(?,?,?,?,?,?)')
        .run(randomUUID(), hostel.id, name, phone, note, now());
    } catch (error) {
      if (/UNIQUE/.test(error.message)) throw new AppError('ALREADY_PENDING', 'An application is already pending for this phone.', 409);
      throw error;
    }
    return { status: 'pending' };
  }
  function decide(session, body) {
    const me = context(session, true);
    const status = choice(body.status, ['approved', 'declined']);
    return transaction(db, () => {
      const request = db.prepare('SELECT id,full_name,phone,status FROM portal_admissions WHERE id=? AND tenant_id=?')
        .get(field(body.id, 'application', 64), me.tenant_id);
      if (!request || request.status !== 'pending') throw new AppError('NOT_PENDING', 'This application is no longer pending.', 409);
      const student = status === 'approved' ? portal.addStudent(session, {
        full_name: request.full_name, phone: request.phone, student_code: field(body.student_code, 'student ID', 64),
        room_label: field(body.room_label, 'room', 100, false)
      }) : null;
      db.prepare('UPDATE portal_admissions SET status=?,student_id=? WHERE id=? AND tenant_id=?')
        .run(status, student?.id ?? null, request.id, me.tenant_id);
      return { status, student_code: student?.student_code };
    });
  }
  function markAttendance(session, body) {
    const me = context(session, true);
    db.prepare(`INSERT INTO portal_attendance(tenant_id,student_id,day,status,recorded_by,updated_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(tenant_id,student_id,day) DO UPDATE SET status=excluded.status,recorded_by=excluded.recorded_by,updated_at=excluded.updated_at`)
      .run(me.tenant_id, rosterStudent(me, body.student_id), date(body.day), choice(body.status, ['present','absent','on_leave']), me.account_id, now());
    return { saved: true };
  }
  function saveFacility(session, body) {
    const me = context(session, true);
    db.prepare(`INSERT INTO portal_facilities(id,tenant_id,name,status,note,checked_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(tenant_id,name COLLATE NOCASE) DO UPDATE SET status=excluded.status,note=excluded.note,checked_at=excluded.checked_at`)
      .run(randomUUID(), me.tenant_id, field(body.name, 'facility name', 100),
        choice(body.status, ['available','limited','unavailable']), field(body.note, 'note', 600, false), now());
    return { saved: true };
  }
  function createFee(session, body) {
    const me = context(session, true);
    const amount = clean(body.amount);
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(amount)) throw new AppError('INVALID_INPUT', 'Enter a valid amount in rupees.');
    const [whole, fraction = ''] = amount.split('.');
    const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (paise < 1) throw new AppError('INVALID_INPUT', 'Enter an amount greater than zero.');
    db.prepare('INSERT INTO portal_fees(id,tenant_id,student_id,title,amount_paise,due_on,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(randomUUID(), me.tenant_id, rosterStudent(me, body.student_id), field(body.title, 'fee description', 100), paise, date(body.due_on), now());
    return { saved: true };
  }
  function recordPayment(session, body) {
    const me = context(session, true);
    const reference = field(body.reference, 'receipt or bank reference', 100);
    const feeId = field(body.id, 'fee', 64);
    let result;
    try {
      result = transaction(db, () => {
        const online = db.prepare("SELECT 1 FROM portal_upi_checkouts WHERE fee_id=? AND tenant_id=? AND status IN('creating','active')").get(feeId, me.tenant_id);
        if (online) throw new AppError('UPI_PENDING', 'Check the online payment status before recording an offline payment.', 409);
        return db.prepare('UPDATE portal_fees SET paid_at=?,receipt_ref=? WHERE tenant_id=? AND id=? AND paid_at IS NULL')
          .run(now(), reference, me.tenant_id, feeId);
      });
    } catch (error) {
      if (/UNIQUE/.test(error.message)) throw new AppError('DUPLICATE_REFERENCE', 'This payment reference has already been used.', 409);
      throw error;
    }
    if (!result.changes) throw new AppError('NOT_DUE', 'The fee is missing or already paid.', 409);
    return { saved: true };
  }

  function importRoster(session, body) {
    context(session, true);
    const records = parseRosterCsv(typeof body.csv === 'string' ? body.csv : '');
    return transaction(db, () => {
      records.forEach((record, index) => {
        try { portal.addStudent(session, record); }
        catch (error) {
          if (!(error instanceof AppError)) throw error;
          throw new AppError(error.code, `Student row ${index + 1}: ${error.message}`, error.status);
        }
      });
      return { imported: records.length };
    });
  }
  return { dashboard, apply, decide, markAttendance, saveFacility, createFee, recordPayment, importRoster };
}
