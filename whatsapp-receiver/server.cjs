'use strict';
const http = require('node:http');
const { createHmac, timingSafeEqual } = require('node:crypto');

const LIMIT = 128 * 1024;
const TTL = 24 * 60 * 60 * 1000;
const MAX_EVENTS = 2048;
const wrap = (res, status, value) => {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(value);
};
const eq = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

function makeServer(env = process.env, audit = console.info, now = Date.now) {
  const verifyToken = env.WHATSAPP_VERIFY_TOKEN || '';
  const appSecret = env.META_APP_SECRET || '';
  const phoneId = env.WHATSAPP_TEST_PHONE_ID || '';
  const sender = env.WHATSAPP_TEST_SENDER || '';
  const webhookEnabled = verifyToken.length >= 24 && appSecret.length >= 24 &&
    /^[0-9]{5,30}$/.test(phoneId) && /^[0-9]{7,15}$/.test(sender);
  const recent = new Map();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/healthz')
        return wrap(res, 200, 'eha-whatsapp-test-receiver:ok');
      if (url.pathname !== '/webhook/whatsapp') return wrap(res, 404, 'not found');
      if (!webhookEnabled) return wrap(res, 503, 'test receiver is not configured');
      if (req.method === 'GET') {
        const challenge = url.searchParams.get('hub.challenge') || '';
        if (url.searchParams.get('hub.mode') !== 'subscribe' ||
            !eq(url.searchParams.get('hub.verify_token'), verifyToken) ||
            !/^[0-9]{1,48}$/.test(challenge)) return wrap(res, 403, 'verification rejected');
        return wrap(res, 200, challenge);
      }
      if (req.method !== 'POST') return wrap(res, 405, 'method not allowed');
      const sig = req.headers['x-hub-signature-256'];
      if (typeof sig !== 'string' || !/^sha256=[a-f0-9]{64}$/.test(sig))
        return wrap(res, 403, 'signature rejected');
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))
        return wrap(res, 415, 'use application/json');
      if (Number(req.headers['content-length']) > LIMIT)
        return wrap(res, 413, 'body too large');
      const pieces = [];
      let length = 0;
      // Default stream destruction is disabled so an oversized request can receive HTTP 413.
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        length += chunk.length;
        if (length > LIMIT) {
          res.setHeader('Connection', 'close');
          return wrap(res, 413, 'body too large');
        }
        pieces.push(chunk);
      }
      const raw = Buffer.concat(pieces);
      const expected = 'sha256=' + createHmac('sha256', appSecret).update(raw).digest('hex');
      if (!eq(sig, expected)) return wrap(res, 403, 'signature rejected');
      let event;
      try { event = JSON.parse(raw.toString('utf8')); } catch {
        return wrap(res, 400, 'invalid JSON');
      }
      if (event?.object !== 'whatsapp_business_account' || !Array.isArray(event.entry))
        return wrap(res, 400, 'invalid webhook envelope');
      const stamp = now();
      for (const [key, expiry] of recent) if (expiry <= stamp) recent.delete(key);
      for (const entry of event.entry) {
        for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
          const value = change?.value;
          if (change?.field !== 'messages' || value?.metadata?.phone_number_id !== phoneId ||
              !Array.isArray(value.messages)) continue;
          for (const msg of value.messages) {
            if (msg?.from !== sender || typeof msg?.id !== 'string' ||
                msg.id.length < 1 || msg.id.length > 256 || recent.has(msg.id)) continue;
            if (recent.size >= MAX_EVENTS) recent.delete(recent.keys().next().value);
            recent.set(msg.id, stamp + TTL);
            // The test receiver deliberately stores no content, numbers, or history,
            // and cannot make outbound calls. Deduplication is per running instance.
            audit('eha_whatsapp_test_event_received');
          }
        }
      }
      return wrap(res, 200, 'EVENT_RECEIVED');
    } catch {
      if (!res.headersSent && !res.destroyed) wrap(res, 400, 'request rejected');
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 3000;
  return server;
}
if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  makeServer().listen(port, '0.0.0.0');
}
module.exports = { makeServer };
