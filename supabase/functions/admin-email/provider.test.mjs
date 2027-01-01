import {test} from 'node:test';
import assert from 'node:assert/strict';
import {providerRequest,classifyProviderResult} from './provider.mjs';
const job={id:'11111111-1111-4111-8111-111111111111',recipient:'fixture@example.invalid'};
test('Brevo uses correct endpoint and stable per-job UUID, recipient and verified sender',()=>{
 const req=providerRequest('brevo','not-a-real-key','owner@example.invalid',job,'Test','No real email');
 assert.equal(req.url,'https://api.brevo.com/v3/smtp/email');
 assert.equal(req.options.headers['api-key'],'not-a-real-key');
 const body=JSON.parse(req.options.body);
 assert.equal(body.sender.email,'owner@example.invalid');
 assert.equal(body.to[0].email,job.recipient);
 assert.equal(body.headers.idempotencyKey,job.id);
 assert.equal(body.textContent,'No real email');
 assert.deepEqual(req,providerRequest('brevo','not-a-real-key','owner@example.invalid',job,'Test','No real email'));
});
test('Resend keeps separate provider routing and idempotency',()=>{
 const req=providerRequest('resend','not-a-real-key','Fixture <owner@example.invalid>',job,'Test','No real email');
 assert.equal(req.url,'https://api.resend.com/emails');
 assert.equal(req.options.headers['Idempotency-Key'],'ultra-admin-alert/'+job.id);
 assert.equal(JSON.parse(req.options.body).to[0],job.recipient);
});
test('Provider result and rejection behavior',()=>{
 assert.equal(classifyProviderResult('brevo',201),'accepted');
 assert.equal(classifyProviderResult('brevo',400,'duplicate_parameter'),'accepted');
 assert.equal(classifyProviderResult('resend',429),'retry');
 assert.equal(classifyProviderResult('brevo',500),'retry');
 assert.equal(classifyProviderResult('brevo',401),'failed');
 assert.throws(()=>providerRequest('unknown','x','x',job,'t','b'));
 assert.throws(()=>providerRequest('brevo','x','display <not-email>',job,'t','b'));
});
