'use strict';
const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { once } = require('node:events');
const { makeServer } = require('./server.cjs');

const env = {
  WHATSAPP_VERIFY_TOKEN: 'synthetic-local-verify-only-token',
  META_APP_SECRET: 'synthetic-local-signing-only-secret',
  WHATSAPP_TEST_PHONE_ID: '100001234567890',
  WHATSAPP_TEST_SENDER: '15550101010'
};
const sent = [];
let server, base;
const route = '/webhook/whatsapp';
before(async () => {
  server = makeServer(env, s => sent.push(s));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
after(() => server?.close());
const event = (id, from = env.WHATSAPP_TEST_SENDER, phone = env.WHATSAPP_TEST_PHONE_ID) => ({
  object: 'whatsapp_business_account',
  entry: [{changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:[{id,from,text:{body:'fixture content must not be logged'}}]}}]}]
});
async function post(value, secret = env.META_APP_SECRET) {
  const body = JSON.stringify(value);
  return fetch(base + route, {method:'POST', body, headers:{
    'content-type':'application/json',
    'x-hub-signature-256':'sha256='+createHmac('sha256',secret).update(body).digest('hex')
  }});
}
test('health is public and does not expose configuration',async()=>{
  const r=await fetch(base+'/healthz');
  assert.equal(r.status,200);assert.equal(await r.text(),'eha-whatsapp-test-receiver:ok');
});
test('Meta challenge is returned only with a matching token',async()=>{
  const q=(token)=>base+route+'?hub.mode=subscribe&hub.challenge=12345&hub.verify_token='+token;
  let r=await fetch(q(env.WHATSAPP_VERIFY_TOKEN)); assert.equal(r.status,200); assert.equal(await r.text(),'12345');
  r=await fetch(q('incorrect-token'));assert.equal(r.status,403);
  r=await fetch(q(env.WHATSAPP_VERIFY_TOKEN).replace('12345','%3Ctag%3E'));assert.equal(r.status,403);
});
test('valid event is accepted once, without logging message data',async()=>{
  let r=await post(event('wamid.fixture'));assert.equal(r.status,200);
  r=await post(event('wamid.fixture'));assert.equal(r.status,200);
  assert.deepEqual(sent,['eha_whatsapp_test_event_received']);
});
test('wrong signatures and oversized bodies are rejected',async()=>{
  assert.equal((await post(event('wamid.invalid'),'different')).status,403);
  assert.equal((await post({blob:'a'.repeat(140000)})).status,413);
  assert.equal(sent.length,1);
});
test('signed updates from other senders or other test accounts are ignored',async()=>{
  assert.equal((await post(event('wamid.foreign','15550109999'))).status,200);
  assert.equal((await post(event('wamid.other',env.WHATSAPP_TEST_SENDER,'999999'))).status,200);
  assert.equal(sent.length,1);
});
test('unconfigured receiver is off; no events are processed',async()=>{
  const blank=makeServer({},()=>assert.fail('unexpected event'));
  blank.listen(0,'127.0.0.1');await once(blank,'listening');
  try{assert.equal((await fetch('http://127.0.0.1:'+blank.address().port+route)).status,503);}
  finally{blank.close();}
});
