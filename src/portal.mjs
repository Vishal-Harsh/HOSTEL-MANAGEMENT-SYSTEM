import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError, now } from './config.mjs';
import { transaction } from './db.mjs';

const cleanPhone = value => String(value || '').replace(/[\s()-]/g, '');
const id = () => randomUUID();
const hashToken = token => createHash('sha256').update(token).digest('hex');
const otpSecret = () => process.env.PORTAL_OTP_SECRET || 'local-development-only-change-before-deploy';
const otpHash = (challengeId, code) => createHmac('sha256', otpSecret()).update(`${challengeId}:${code}`).digest('hex');

async function deliverOtp(phone, code) {
  const { TWILIO_ACCOUNT_SID: account, TWILIO_AUTH_TOKEN: auth, TWILIO_FROM_NUMBER: from } = process.env;
  if (!account || !auth || !from) {
    if (process.env.NODE_ENV !== 'production' && process.env.PORTAL_LOCAL_OTP === '1') return { developmentCode: code };
    throw new AppError('OTP_NOT_CONFIGURED', 'Phone verification is not configured yet. Contact the hostel administrator.', 503);
  }
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`, {
    method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${account}:${auth}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: phone, From: from, Body: `Your Haven verification code is ${code}. It expires in 5 minutes.` }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new AppError('OTP_DELIVERY_FAILED', 'The verification code could not be sent. Check the phone number and try again.', 502);
  return { provider: 'twilio' };
}

export function createPortal(db) {
  async function challenge(session, phone, purpose, payload) {
    if (process.env.NODE_ENV === 'production' && (process.env.PORTAL_OTP_SECRET || '').length < 32) {
      throw new AppError('OTP_NOT_CONFIGURED', 'Phone verification is not configured yet.', 503);
    }
    const code = String(randomInt(100000, 1000000));
    const challengeId = id(), created = now(), expires = new Date(Date.now() + 5 * 60_000).toISOString();
    transaction(db, () => {
      const lastMinute = new Date(Date.now() - 60000).toISOString();
      const lastHour = new Date(Date.now() - 3600000).toISOString();
      const recent = db.prepare('SELECT COUNT(*) n, MAX(created_at) latest FROM portal_otp_challenges WHERE phone=? AND created_at>?').get(phone, lastHour);
      if (recent.n >= 5 || recent.latest > lastMinute) throw new AppError('OTP_RATE_LIMIT', 'Please wait before requesting another code.', 429);
      db.prepare('INSERT INTO portal_otp_challenges(id,phone,purpose,payload,otp_hash,expires_at,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(challengeId, phone, purpose, JSON.stringify({ ...payload, browser: hashToken(session.id) }), otpHash(challengeId, code), expires, created);
    });
    try {
      return { challenge_id: challengeId, expires_in_seconds: 300, ...await deliverOtp(phone, code) };
    } catch (error) {
      db.prepare("UPDATE portal_otp_challenges SET consumed_at=?, otp_hash=NULL, payload='{}' WHERE id=?").run(now(), challengeId);
      throw error;
    }
  }

  function validateChallenge(session, challengeId, code, purpose) {
    const row = db.prepare('SELECT * FROM portal_otp_challenges WHERE id=? AND purpose=?').get(challengeId, purpose);
    if (!row || row.consumed_at || Date.parse(row.expires_at) <= Date.now() || JSON.parse(row.payload).browser !== hashToken(session.id)) throw new AppError('OTP_EXPIRED', 'That code has expired. Request a new one.');
    if (row.attempts >= 5) throw new AppError('OTP_LOCKED', 'Too many incorrect attempts. Request a new code.', 429);
    const expected = Buffer.from(row.otp_hash || ''), actual = Buffer.from(otpHash(challengeId, String(code || '')));
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      db.prepare('UPDATE portal_otp_challenges SET attempts=attempts+1 WHERE id=?').run(challengeId);
      throw new AppError('OTP_INVALID', 'That code is incorrect. Check it and try again.');
    }
    return row;
  }

  function attachSession(session, accountId, tenantId, membershipId) {
    const expires = new Date(Date.now() + 6 * 60 * 60_000).toISOString();
    db.prepare(`INSERT INTO portal_sessions(token_hash,account_id,tenant_id,membership_id,csrf,expires_at,created_at) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(token_hash) DO UPDATE SET account_id=excluded.account_id,tenant_id=excluded.tenant_id,membership_id=excluded.membership_id,csrf=excluded.csrf,expires_at=excluded.expires_at`)
      .run(hashToken(session.id), accountId, tenantId, membershipId, session.csrf, expires, now());
  }

  function restoreSession(session) {
    const row = db.prepare(`SELECT account_id accountId,tenant_id tenantId,membership_id membershipId,csrf,expires_at expiresAt
      FROM portal_sessions WHERE token_hash=?`).get(hashToken(session.id));
    if (!row || Date.parse(row.expiresAt) < Date.now()) return null;
    return row;
  }

  function profile(session) {
    const auth = restoreSession(session); if (!auth) return null;
    return db.prepare(`SELECT t.id tenant_id,t.name tenant_name,t.kind,m.role,COALESCE(s.full_name,a.full_name) full_name,a.phone,
      s.id student_id,s.student_code,s.room_label,s.status student_status
      FROM portal_memberships m JOIN portal_accounts a ON a.id=m.account_id JOIN portal_tenants t ON t.id=m.tenant_id
      LEFT JOIN portal_students s ON s.id=m.student_record_id
      WHERE m.id=? AND m.account_id=? AND m.tenant_id=? AND m.status='active' AND t.status='active'
      AND (m.role='admin' OR (s.tenant_id=m.tenant_id AND s.status='active' AND s.phone=a.phone))`)
      .get(auth.membershipId, auth.accountId, auth.tenantId) || null;
  }

  async function beginAdmin(session, body) {
    const fullName = String(body.full_name || '').trim(), phone = cleanPhone(body.phone), workspace = String(body.workspace_name || '').trim(), kind = body.kind;
    if (fullName.length < 2 || fullName.length > 100 || workspace.length < 2 || workspace.length > 100 || !/^\+[1-9]\d{7,14}$/.test(phone) || !['independent', 'college_hostel'].includes(kind)) throw new AppError('INVALID_INPUT', 'Enter a name and workspace name between 2 and 100 characters, a valid phone with country code, and a workspace type.');
    return challenge(session, phone, 'admin_register', { fullName, workspace, kind });
  }

  async function beginStudent(session, body) {
    const phone = cleanPhone(body.phone), studentCode = String(body.student_code || '').trim().toUpperCase();
    if (!/^\+[1-9]\d{7,14}$/.test(phone) || !studentCode || studentCode.length > 64) throw new AppError('INVALID_INPUT', 'Enter your student ID and phone number with country code.');
    if (!studentMatches(phone, studentCode).length) throw new AppError('STUDENT_NOT_MATCHED', 'No unlinked student record matches those details. If you already joined, sign in instead.');
    return challenge(session, phone, 'student_join', { studentCode });
  }

  function studentMatches(phone, studentCode) {
    return db.prepare(`SELECT s.id student_id,t.id tenant_id,t.name tenant_name
      FROM portal_students s JOIN portal_tenants t ON t.id=s.tenant_id
      WHERE upper(s.student_code)=? AND s.phone=? AND s.status='active' AND t.status='active'
      AND NOT EXISTS (
        SELECT 1 FROM portal_memberships m JOIN portal_accounts a ON a.id=m.account_id
        WHERE m.tenant_id=t.id AND (m.student_record_id=s.id OR a.phone=s.phone)
      ) ORDER BY t.name,t.id`).all(studentCode, phone);
  }

  function chooseWorkspace(matches, tenantId) {
    if (!matches.length) throw new AppError('WORKSPACE_UNAVAILABLE', 'This account no longer has access to a matching hostel.', 401);
    if (tenantId) {
      const match = matches.find(item => item.tenant_id === tenantId);
      if (!match) throw new AppError('WORKSPACE_UNAVAILABLE', 'Choose a hostel linked to your account.', 401);
      return match;
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function workspaceChoices(matches) {
    return { workspaces: matches.map(({ tenant_id, tenant_name }) => ({ id: tenant_id, name: tenant_name })) };
  }

  function accountFor(phone, fullName) {
    const existing = db.prepare('SELECT id FROM portal_accounts WHERE phone=?').get(phone);
    if (existing) return existing.id;
    const accountId = id();
    db.prepare('INSERT INTO portal_accounts(id,full_name,phone,created_at) VALUES(?,?,?,?)').run(accountId, fullName, phone, now());
    return accountId;
  }

  function consume(row) {
    const result = db.prepare("UPDATE portal_otp_challenges SET consumed_at=?,otp_hash=NULL,payload='{}' WHERE id=? AND consumed_at IS NULL AND attempts<5 AND expires_at>?").run(now(), row.id, now());
    if (!result.changes) throw new AppError('OTP_EXPIRED', 'That code has expired. Request a new one.');
  }

  function verify(session, nextSession, body) {
    const purpose = body.purpose;
    if (!['admin_register', 'student_join'].includes(purpose)) throw new AppError('INVALID_INPUT', 'Choose an account setup method.');
    const row = validateChallenge(session, String(body.challenge_id || ''), body.code, purpose), payload = JSON.parse(row.payload);
    return transaction(db, () => {
      let match;
      if (purpose === 'student_join') {
        const matches = studentMatches(row.phone, payload.studentCode);
        match = chooseWorkspace(matches, body.tenant_id);
        if (!match) return workspaceChoices(matches);
      }
      consume(row);
      const membershipId = id();
      if (purpose === 'admin_register') {
        const accountId = accountFor(row.phone, payload.fullName);
        const tenantId = id();
        let joinCode;
        do {
          joinCode = randomBytes(4).toString('hex').toUpperCase();
        } while (db.prepare('SELECT 1 FROM portal_tenants WHERE join_code=?').get(joinCode));
        db.prepare('INSERT INTO portal_tenants(id,name,join_code,kind,created_at) VALUES(?,?,?,?,?)')
          .run(tenantId, payload.workspace, joinCode, payload.kind, now());
        db.prepare("INSERT INTO portal_memberships(id,tenant_id,account_id,role,created_at) VALUES(?,?,?,'admin',?)")
          .run(membershipId, tenantId, accountId, now());
        attachSession(nextSession, accountId, tenantId, membershipId);
      } else {
        const student = db.prepare('SELECT full_name FROM portal_students WHERE id=? AND tenant_id=?').get(match.student_id, match.tenant_id);
        const accountId = accountFor(row.phone, student.full_name);
        db.prepare("INSERT INTO portal_memberships(id,tenant_id,account_id,role,student_record_id,created_at) VALUES(?,?,?,'student',?,?)")
          .run(membershipId, match.tenant_id, accountId, match.student_id, now());
        attachSession(nextSession, accountId, match.tenant_id, membershipId);
      }
      logout(session);
      return { authenticated: true, profile: profile(nextSession), csrf: nextSession.csrf };
    });
  }

  async function beginLogin(session, body) {
    const phone = cleanPhone(body.phone);
    if (!/^\+[1-9]\d{7,14}$/.test(phone) || !['admin', 'student'].includes(body.role)) throw new AppError('INVALID_INPUT', 'Enter your phone number with country code.');
    if (!loginMatches(phone, body.role).length) throw new AppError('LOGIN_NOT_FOUND', 'No active account matches this phone number in this portal.', 401);
    return challenge(session, phone, 'login', { role: body.role });
  }

  function loginMatches(phone, role) {
    return db.prepare(`SELECT a.id account_id,m.tenant_id,m.id membership_id,t.name tenant_name
      FROM portal_accounts a JOIN portal_memberships m ON m.account_id=a.id
      JOIN portal_tenants t ON t.id=m.tenant_id
      LEFT JOIN portal_students s ON s.id=m.student_record_id AND s.tenant_id=t.id
      WHERE a.phone=? AND m.role=? AND m.status='active' AND t.status='active'
      AND (m.role='admin' OR (s.status='active' AND s.phone=a.phone)) ORDER BY t.name,t.id`).all(phone, role);
  }

  function verifyLogin(session, nextSession, body) {
    const row = validateChallenge(session, String(body.challenge_id || ''), body.code, 'login'), payload = JSON.parse(row.payload);
    return transaction(db, () => {
      const matches = loginMatches(row.phone, payload.role);
      const match = chooseWorkspace(matches, body.tenant_id);
      if (!match) return workspaceChoices(matches);
      consume(row);
      attachSession(nextSession, match.account_id, match.tenant_id, match.membership_id);
      const me = profile(nextSession);
      if (!me) throw new AppError('LOGIN_NOT_FOUND', 'This account no longer has access to the workspace.', 401);
      logout(session);
      return { authenticated: true, profile: me, csrf: nextSession.csrf };
    });
  }

  function addStudent(session, body) {
    const me = profile(session); if (!me || me.role !== 'admin') throw new AppError('FORBIDDEN', 'Only hostel admins can add student records.', 403);
    const fullName = String(body.full_name || '').trim(), studentCode = String(body.student_code || '').trim().toUpperCase(), phone = cleanPhone(body.phone), email = String(body.email || '').trim(), room = String(body.room_label || '').trim();
    if (fullName.length < 2 || fullName.length > 100 || studentCode.length < 2 || studentCode.length > 64 || room.length > 100 || email.length > 254 || !/^\+[1-9]\d{7,14}$/.test(phone)) throw new AppError('INVALID_INPUT', 'Enter a valid name, student ID, and phone with country code.');
    const studentId = id();
    try { db.prepare(`INSERT INTO portal_students(id,tenant_id,student_code,full_name,phone,email,room_label,created_at) VALUES(?,?,?,?,?,?,?,?)`).run(studentId, me.tenant_id, studentCode, fullName, phone, email, room, now()); }
    catch (e) { if (/UNIQUE/.test(e.message)) throw new AppError('STUDENT_ID_EXISTS', 'That student ID is already in this hostel.', 409); throw e; }
    return { id: studentId, student_code: studentCode, full_name: fullName, phone, email, room_label: room, status: 'active' };
  }

  function roster(session) {
    const me = profile(session); if (!me || me.role !== 'admin') throw new AppError('FORBIDDEN', 'Only hostel admins can view the student roster.', 403);
    return db.prepare(`SELECT id,student_code,full_name,phone,email,room_label,status,created_at FROM portal_students WHERE tenant_id=? ORDER BY full_name`).all(me.tenant_id);
  }

  function logout(session) {
    db.prepare('DELETE FROM portal_sessions WHERE token_hash=?').run(hashToken(session.id));
  }

  function support(session) {
    const me = profile(session);
    if (!me) throw new AppError('UNAUTHORIZED', 'Sign in to see support requests.', 401);
    const query = `SELECT r.id,r.subject,r.description,r.status,r.resolution,r.created_at,r.updated_at,s.full_name student_name
      FROM portal_support r JOIN portal_students s ON s.id=r.student_id AND s.tenant_id=r.tenant_id
      WHERE r.tenant_id=?`;
    return me.role === 'admin'
      ? db.prepare(query + ' ORDER BY r.updated_at DESC').all(me.tenant_id)
      : db.prepare(query + ' AND r.student_id=? ORDER BY r.updated_at DESC').all(me.tenant_id, me.student_id);
  }

  function createSupport(session, body) {
    const me = profile(session);
    if (me?.role !== 'student') throw new AppError('FORBIDDEN', 'Sign in as a student to send a request.', 403);
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (subject.length < 2 || subject.length > 100 || description.length < 2 || description.length > 2000) {
      throw new AppError('INVALID_INPUT', 'Enter a subject and describe the issue in up to 2,000 characters.');
    }
    const requestId = id(), created = now();
    db.prepare(`INSERT INTO portal_support(id,tenant_id,student_id,subject,description,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?)`).run(requestId, me.tenant_id, me.student_id, subject, description, created, created);
    return { id: requestId, status: 'open' };
  }

  function updateSupport(session, body) {
    const me = profile(session);
    if (me?.role !== 'admin') throw new AppError('FORBIDDEN', 'Only hostel admins can update requests.', 403);
    const resolution = typeof body.resolution === 'string' ? body.resolution.trim() : '';
    if (typeof body.id !== 'string' || !['open', 'in_progress', 'resolved'].includes(body.status) || resolution.length > 1000 || (body.status === 'resolved' && !resolution)) {
      throw new AppError('INVALID_INPUT', 'Choose a status and add a short note when resolving a request.');
    }
    const result = db.prepare('UPDATE portal_support SET status=?,resolution=?,updated_at=? WHERE id=? AND tenant_id=?')
      .run(body.status, resolution, now(), body.id, me.tenant_id);
    if (!result.changes) throw new AppError('NOT_FOUND', 'Request not found.', 404);
    return { id: body.id, status: body.status };
  }

  return { beginAdmin, beginStudent, verify, beginLogin, verifyLogin, profile, addStudent, roster, logout, support, createSupport, updateSupport };
}
