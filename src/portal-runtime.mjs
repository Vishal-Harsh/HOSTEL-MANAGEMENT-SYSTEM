import { isIP } from 'node:net';
import { AppError } from './config.mjs';

export function portalRuntime(port, env = process.env) {
  const production = env.NODE_ENV === 'production';
  const bind = env.HAVEN_BIND_ADDRESS || '127.0.0.1';
  const proxy = String(env.HAVEN_PROXY_IP || '').trim();
  const publicOrigin = String(env.HAVEN_PUBLIC_ORIGIN || '').trim();
  const localOrigins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  let external;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
  if (!isIP(bind) || (proxy && !isIP(proxy))) throw new Error('Set valid IP addresses for HAVEN_BIND_ADDRESS and HAVEN_PROXY_IP.');
  if (publicOrigin) {
    try { external = new URL(publicOrigin); } catch { /* Configuration error reported below. */ }
    if (!external || external.protocol !== 'https:' || external.origin !== publicOrigin) {
      throw new Error('Set HAVEN_PUBLIC_ORIGIN to an HTTPS origin without a path or trailing slash.');
    }
  }
  if (production) {
    if (!external) throw new Error('HAVEN_PUBLIC_ORIGIN is required in production.');
    if ((env.PORTAL_OTP_SECRET || '').length < 32) throw new Error('Set a dedicated PORTAL_OTP_SECRET with at least 32 characters.');
    if (![env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN, env.TWILIO_FROM_NUMBER].every(value => value?.trim())) {
      throw new Error('Configure the live SMS sender before starting Haven in production.');
    }
    if (!env.HAVEN_DB || env.HAVEN_DB === ':memory:') throw new Error('Set HAVEN_DB to a database file on persistent storage.');
  } else if (bind !== '127.0.0.1' && bind !== '::1') {
    throw new Error('Development can only listen on the local computer.');
  }
  const allowedOrigins = new Set(production ? [external.origin] : localOrigins);
  const allowedHosts = new Set([...allowedOrigins].map(origin => new URL(origin).host));
  if (bind === '::1' && !production) {
    allowedOrigins.add(`http://[::1]:${port}`);
    allowedHosts.add(`[::1]:${port}`);
  }
  const normalized = address => address?.replace(/^::ffff:/, '');

  function clientAddress(request) {
    const remote = normalized(request.socket.remoteAddress);
    if (!proxy || remote !== normalized(proxy)) return remote || 'unknown';
    const forwarded = request.headers['x-forwarded-for'];
    const lastHop = typeof forwarded === 'string' ? normalized(forwarded.split(',').at(-1).trim()) : null;
    return isIP(lastHop || '') ? lastHop : remote;
  }
  return { production, bind, publicOrigin, allowedHosts, allowedOrigins, clientAddress };
}

export function createPortalThrottle() {
  const buckets = new Map();
  let nextSweep = 0;
  return function claim(scope, address, limit, windowMs) {
    const time = Date.now();
    if (time >= nextSweep) {
      for (const [key, bucket] of buckets) if (bucket.expires <= time) buckets.delete(key);
      nextSweep = time + 30000;
    }
    const key = `${scope}:${address}`;
    let bucket = buckets.get(key);
    if (!bucket || bucket.expires <= time) {
      if (buckets.size >= 10000 && !bucket) throw new AppError('RATE_LIMITED', 'Too many requests. Try again shortly.', 429);
      bucket = { count: 0, expires: time + windowMs };
      buckets.set(key, bucket);
    }
    if (bucket.count >= limit) throw new AppError('RATE_LIMITED', 'Too many requests. Try again shortly.', 429);
    bucket.count += 1;
  };
}
