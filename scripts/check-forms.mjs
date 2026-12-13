import assert from 'node:assert/strict';
import test from 'node:test';
import { serve } from '../worker/index.mjs';
import forms from '../src/data/forms.mjs';
import routes from '../.astro/form-routes.json' with { type:'json' };

const base = 'https://site.example';
const now = new Date('2026-01-01T00:00:00Z');
const inboxes = Object.fromEntries(Object.values(forms).map(f => [f.inbox, f.inbox+'@example.org']));
function valid(id) {
  const body = new URLSearchParams();
  for (const f of (forms[id].inputFields || forms[id].fields).filter(f => f.type !== 'section')) {
    const value = f.options?.[0] ?? ({email:'visitor@example.org',date:'2026-03-12',number:'4',tel:'0400 000 000'}[f.type]) ?? 'Sample';
    body.append(f.id,value);
  }
  return body;
}
function submit(id,body,env,options = {}) {
  const request = new Request(base+'/forms/'+id,{
    method:'POST',body,headers:{Origin:base,Accept:'application/json',...options.headers},
  });
  return serve(request,env,options.now ?? now);
}
function mailbox() {
  const sent = [];
  const env = {
    FORM_MODE:'send',FORM_FROM:'forms@example.org',FORM_RECIPIENTS:JSON.stringify(inboxes),
    FORM_LIMIT:{limit:async()=>({success:true})},EMAIL:{send:async message => {sent.push(message);return {messageId:'test-accepted'};}},
  };
  return {sent,env};
}
// A cutover build retires the old mail-only endpoints. Exercise the active handler.
const crmEnabled = Boolean(Object.values(routes)[0]?.crmOrigin);
const legacyTest = crmEnabled ? test.skip : test;
if (crmEnabled) test('old endpoints cannot bypass CRM capture or spam protection',async()=>{
  for (const id of Object.keys(forms)) {
    const {env,sent}=mailbox();
    assert.equal((await submit(id,valid(id),env)).status,410,id);
    assert.equal(sent.length,0);
  }
});
legacyTest('every church form sends validated answers to its configured team', async () => {
  for (const [id,form] of Object.entries(forms)) {
    const {sent,env} = mailbox(), body = valid(id);
    body.set('to','unauthorised@example.org');
    const response = await submit(id,body,env);
    assert.equal(response.status,200,id);
    if (form.handoff) {
      assert.equal(sent.length,0,id);
      assert.equal((await response.json()).handoff.action,form.handoff.action,id);
      continue;
    }
    assert.equal(sent.length,form.welcome ? 2 : 1,id);
    assert.equal(sent[0].to,inboxes[form.inbox],id);
    if (form.fields.some(f=>f.type==='email')) assert.equal(sent[0].replyTo,'visitor@example.org');
    assert(sent[0].text && sent[0].html);
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    assert(routes[id].path);
  }
});
legacyTest('new visitors receive campus-specific next steps, copied to the office, with private questions going only to the campus', async () => {
  for (const [campus, inbox] of Object.entries({goldcoast:'pastoral', toowoomba:'toowoomba', philippines:'philippines'})) {
    const id = 'connect-' + campus;
    const { env, sent } = mailbox();
    const body = new URLSearchParams({name:'Sample Visitor', email:'visitor@example.org'});
    assert.equal((await submit(id, body, env)).status, 200);
    assert.equal(sent[0].to, inboxes[inbox]);
    assert.equal(routes[id].path, '/' + campus + '/links');
    const welcome = forms[id].welcome;
    assert.equal(sent[1].to, 'visitor@example.org');
    assert.deepEqual(sent[1].cc, ['info@presence.org.au']);
    assert.equal(sent[1].replyTo, 'info@presence.org.au');
    for (const step of welcome.steps) assert(sent[1].text.includes(routes[id].origin + step.path));
    body.set('interests', welcome.steps[1].label);
    body.set('message', 'A private question about attending');
    body.set('cc', 'wrong@example.org');
    assert.equal((await submit(id, body, env)).status, 200);
    assert(sent[2].text.includes(body.get('message')));
    assert(!sent[3].text.includes(body.get('message')) && !sent[3].html.includes(body.get('message')));
    assert.deepEqual(sent[3].cc, ['info@presence.org.au']);
    assert(sent[3].text.includes(welcome.steps[1].path));
    assert(!sent[3].text.includes(welcome.steps[0].label));
    body.delete('email');
    assert.equal((await submit(id, body, env)).status, 422);
    assert.equal(sent.length, 4);
  }
});
legacyTest('welcome delivery reports a partial failure accurately and demo forms send nothing', async () => {
  const { env, sent } = mailbox(), id = 'connect-goldcoast', body = valid(id);
  assert.equal((await submit(id, body, { ...env, FORM_MODE:'preview' })).status, 200);
  assert.equal(sent.length, 0);
  env.EMAIL.send = async message => { sent.push(message); return sent.length === 1 ? {messageId:'accepted'} : {}; };
  const reply = await submit(id, body, env);
  assert.match((await reply.json()).message, /received your details.*couldn’t send/);
});
legacyTest('global prayer and praise forms require a valid location and keep prayer-network consent optional', async () => {
  for (const id of ['prayer-requests','praise-reports','prayer-requestpraise-report','prayerapp']) {
    const body = valid(id), {env, sent} = mailbox();
    body.delete('location');
    assert.equal((await submit(id,body,env)).status,422);
    body.set('location','Unknown place');
    assert.equal((await submit(id,body,env)).status,422);
    body.delete('share-with-prayer-network');
    assert(routes[id].locationOptions.length > 1);
    for (const location of routes[id].locationOptions) {
      body.set('location', location);
      assert.equal((await submit(id,body,env)).status,200);
      const message = sent.at(-1);
      assert.equal(message.to, inboxes.pastoral);
      assert(message.text.includes('Which location do you attend?\n' + location));
      assert.equal(message.cc, undefined);
    }
  }
});
legacyTest('required acknowledgements, optional sharing, choices and escaping are preserved', async () => {
  const {sent,env} = mailbox(), id = 'prayer-requestpraise-report', body=valid(id);
  body.delete('share-with-prayer-network'); body.delete('duty-of-care');
  assert.equal((await submit(id,body,env)).status,422);
  body.set('duty-of-care',forms[id].fields.find(f=>f.id==='duty-of-care').options[0]);
  body.set('select-option','Forged option');
  assert.equal((await submit(id,body,env)).status,422);
  body.set('select-option','Prayer Request');
  body.set('name','<Sample>');
  assert.equal((await submit(id,body,env)).status,200);
  assert.equal(sent.length,1);
  assert(sent[0].text.includes('Not selected'));
  assert(sent[0].html.includes('&lt;Sample&gt;'));
});
legacyTest('preview, closed registration, bad origin, rate limits and delivery failures',async()=>{
  const {env,sent}=mailbox(), id='toowoomba', body=valid(id);
  const preview=await submit(id,body,{...env,FORM_MODE:'preview'});
  assert.equal((await preview.json()).message,'Thank you.');
  assert.equal(sent.length,0);
  assert.equal((await submit('volmovie',valid('volmovie'),env,{now:new Date('2027-01-01')})).status,410);
  assert.equal((await submit(id,body,env,{headers:{Origin:'https://other.example'}})).status,403);
  assert.equal((await submit(id,body,{...env,FORM_RECIPIENTS:'{}'})).status,503);
  assert.equal((await submit(id,body,{...env,FORM_LIMIT:{limit:async()=>({success:false})}})).status,429);
  assert.equal((await submit(id,body,{...env,EMAIL:{send:async()=>({})}})).status,503);
  body.set('_website','autofilled');assert.equal((await submit(id,body,env)).status,400);
  assert.equal(sent.length,0);
});
legacyTest('a native submission redirects once to a readable receipt',async()=>{
  const {env,sent}=mailbox();
  const response=await submit('toowoomba',valid('toowoomba'),env,{headers:{Accept:'text/html'}});
  assert.equal(response.status,303);
  const receipt=await serve(new Request(new URL(response.headers.get('Location'),base)),env,now);
  assert.match(await receipt.text(),/sent to the church team/);
  assert.equal(sent.length,1);
});

legacyTest('standalone previews stop before external subscription and checkout', async () => {
  for (const id of ['newsletter-enewsletter','toowoomba-paypal']) {
    const r = await submit(id, valid(id), {FORM_MODE:'preview'});
    assert.equal(r.status, 200);
    assert.equal((await r.json()).handoff, undefined);
  }
});
test('provider handoffs expose only the fields declared for that destination', async () => {
  const { providerHandoff } = await import('../worker/provider-handoff.mjs');
  const original = forms['newsletter-enewsletter'];
  const form = {...original, fields:[...original.fields,{id:'notes',type:'text'}]};
  const response = providerHandoff(new Request(base,{headers:{Accept:'application/json'}}), form,
    {EMAIL:['person@example.org'],FNAME:['A'],LNAME:['B'],notes:['Internal notes']},base);
  assert.equal(Object.hasOwn((await response.json()).handoff.fields, 'notes'), false);
});
