import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError, now } from './config.mjs';
import { transaction } from './db.mjs';

const providerHost = 'https://api.razorpay.com/v1/payments/qr_codes';
const localClock = () => Math.floor(Date.now() / 1000);
const validQr = value => typeof value === 'string' && /^qr_[a-zA-Z0-9]+$/.test(value);
const validPayment = value => typeof value === 'string' && /^pay_[a-zA-Z0-9]+$/.test(value);

function qrLink(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (['https://rzp.io', 'https://rzp.in', 'https://razorpay.com', 'https://cdn.razorpay.com'].includes(url.origin)
      && !url.username && !url.password) return url.href;
  } catch { /* Treat unexpected provider links as unavailable. */ }
  return null;
}

export function createPortalPayments(db, portal, env = process.env) {
  const tenant = env.HAVEN_UPI_TENANT_ID;
  const merchant = env.HAVEN_RAZORPAY_ACCOUNT_ID;
  const key = env.HAVEN_RAZORPAY_KEY_ID;
  const secret = env.HAVEN_RAZORPAY_KEY_SECRET;
  const webhookSecret = env.HAVEN_RAZORPAY_WEBHOOK_SECRET;
  const configured = Boolean(tenant && merchant && key && secret && webhookSecret);
  const available = profile => configured && profile?.tenant_id === tenant;
  function providerHeaders() {
    return { Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`, 'Content-Type': 'application/json' };
  }
  async function provider(path = '', body) {
    try {
      return await fetch(providerHost + path, {
        method: body ? 'POST' : 'GET', headers: providerHeaders(), redirect: 'error',
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000)
      });
    } catch {
      throw new AppError('PAYMENT_PROVIDER_UNREACHABLE', 'Unable to confirm the payment request. Check again with your hostel before sending another payment.', 502);
    }
  }
  const inProgress = feeId => db.prepare("SELECT * FROM portal_upi_checkouts WHERE fee_id=? AND status IN('creating','active')").get(feeId);

  async function checkout(session, body, { checkOnly = false } = {}) {
    const profile = portal.profile(session);
    if (!available(profile) || (profile.role !== 'student' && !checkOnly)) {
      throw new AppError('UPI_UNAVAILABLE', 'Online payment is unavailable for this account.', 403);
    }
    const feeId = typeof body.id === 'string' ? body.id : '';
    const fee = profile.role === 'admin'
      ? db.prepare('SELECT * FROM portal_fees WHERE id=? AND tenant_id=?').get(feeId, profile.tenant_id)
      : db.prepare('SELECT * FROM portal_fees WHERE id=? AND tenant_id=? AND student_id=?').get(feeId, profile.tenant_id, profile.student_id);
    if (!fee) throw new AppError('FEE_NOT_FOUND', 'Fee not found.', 404);
    if (fee.paid_at) return { status: 'paid' };

    const current = inProgress(fee.id);
    if (current) {
      if (current.merchant_id !== merchant) throw new AppError('UPI_REVIEW', 'A payment request already exists under a different payment account. Contact the hostel.', 409);
      if (current.status === 'creating') return { status: 'review' };
      if (checkOnly || current.expires_at <= localClock()) {
        const response = await provider(`/${current.provider_qr_id}`);
        if (!response.ok) throw new AppError('UPI_REVIEW', 'Unable to check payment status. Try again shortly.', 502);
        const qr = await response.json();
        const latest = db.prepare('SELECT paid_at FROM portal_fees WHERE id=?').get(fee.id);
        if (latest.paid_at) return { status: 'paid' };
        if (qr.id !== current.provider_qr_id) throw new AppError('UPI_REVIEW', 'Unable to confirm this payment request.', 502);
        if (qr.payments_count_received > 0) return { status: 'confirming' };
        if (qr.status === 'closed' && qr.payments_count_received === 0) {
          db.prepare("UPDATE portal_upi_checkouts SET status='closed' WHERE id=? AND status='active'").run(current.id);
          return { status: 'expired' };
        }
      }
      if (current.expires_at <= localClock()) return { status: 'confirming' };
      return { status: 'active', image_url: current.image_url };
    }
    if (checkOnly) return { status: 'unpaid' };

    const reservation = transaction(db, () => {
      const record = db.prepare('SELECT paid_at FROM portal_fees WHERE id=?').get(fee.id);
      if (record.paid_at || inProgress(fee.id)) return null;
      const attempt = { id: randomUUID(), expires: localClock() + 1800 };
      db.prepare(`INSERT INTO portal_upi_checkouts(id,fee_id,tenant_id,merchant_id,amount_paise,status,expires_at,created_at)
        VALUES(?,?,?,?,?,'creating',?,?)`).run(attempt.id, fee.id, tenant, merchant, fee.amount_paise, attempt.expires, now());
      return attempt;
    });
    if (!reservation) return { status: 'confirming' };
    const response = await provider('', {
      type: 'upi_qr', name: 'Haven hostel fee', usage: 'single_use', fixed_amount: true,
      payment_amount: fee.amount_paise, close_by: reservation.expires, notes: { haven_checkout_id: reservation.id }
    });
    if (!response.ok) {
      if ([400, 401, 403, 404, 422].includes(response.status)) {
        db.prepare("UPDATE portal_upi_checkouts SET status='closed' WHERE id=? AND status='creating'").run(reservation.id);
      }
      throw new AppError('UPI_CREATE_FAILED', 'Could not create a payment QR. Contact your hostel if the issue continues.', 502);
    }
    const qr = await response.json();
    const link = qrLink(qr.image_url);
    if (!validQr(qr.id) || !link || qr.status !== 'active' || qr.payment_amount !== fee.amount_paise || qr.fixed_amount !== true || qr.usage !== 'single_use') {
      throw new AppError('UPI_REVIEW', 'Unable to confirm the QR details. Contact your hostel.', 502);
    }
    const change = db.prepare(`UPDATE portal_upi_checkouts SET provider_qr_id=?,image_url=?,status='active'
      WHERE id=? AND status='creating'`).run(qr.id, link, reservation.id);
    return change.changes ? { status: 'active', image_url: link } : { status: 'paid' };
  }

  function receive(raw, signature) {
    if (!configured) throw new AppError('NOT_FOUND', 'Endpoint not found.', 404);
    const expected = createHmac('sha256', webhookSecret).update(raw).digest();
    if (typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)
      || !timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw new AppError('INVALID_SIGNATURE', 'Invalid signature.', 401);
    let event;
    try { event = JSON.parse(raw.toString('utf8')); } catch { throw new AppError('INVALID_JSON', 'Invalid webhook body.'); }
    if (event?.account_id !== merchant) throw new AppError('INVALID_ACCOUNT', 'Invalid merchant account.', 403);
    if (event.event !== 'qr_code.credited') return;
    const qr = event.payload?.qr_code?.entity;
    const payment = event.payload?.payment?.entity;
    if (!validQr(qr?.id) || !validPayment(payment?.id)) throw new AppError('INVALID_EVENT', 'Missing payment or QR identifier.');
    transaction(db, () => {
      const record = db.prepare(`SELECT c.*,f.paid_at,f.receipt_ref,f.amount_paise fee_amount
        FROM portal_upi_checkouts c JOIN portal_fees f ON f.id=c.fee_id AND f.tenant_id=c.tenant_id
        WHERE c.tenant_id=? AND c.merchant_id=? AND
          (c.provider_qr_id=? OR (c.provider_qr_id IS NULL AND c.status='creating' AND c.id=?))`)
        .get(tenant, merchant, qr.id, typeof qr.notes?.haven_checkout_id === 'string' ? qr.notes.haven_checkout_id : '');
      if (!record) return;
      if (record.payment_id === payment.id && record.receipt_ref === payment.id) return;
      if (record.paid_at || record.status === 'closed' || qr.type !== 'upi_qr' || qr.usage !== 'single_use' ||
        qr.fixed_amount !== true || qr.payment_amount !== record.amount_paise ||
        payment.status !== 'captured' || payment.method !== 'upi' || payment.currency !== 'INR' ||
        payment.amount !== record.amount_paise || payment.amount !== record.fee_amount || payment.amount_refunded !== 0) {
        throw new AppError('PAYMENT_REVIEW', 'Payment details require reconciliation.', 409);
      }
      db.prepare('UPDATE portal_fees SET paid_at=?,receipt_ref=? WHERE id=? AND tenant_id=? AND paid_at IS NULL')
        .run(now(), payment.id, record.fee_id, tenant);
      db.prepare("UPDATE portal_upi_checkouts SET status='credited',provider_qr_id=?,payment_id=? WHERE id=?")
        .run(qr.id, payment.id, record.id);
    });
  }
  return { available, checkout, receive };
}
