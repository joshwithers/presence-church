import assert from 'node:assert/strict';
import test from 'node:test';
import { serve } from '../worker/index.mjs';
import forms from '../src/data/forms.json' with { type:'json' };
import routes from '../.astro/form-routes.json' with { type:'json' };

const base = 'https://site.example';
const now = new Date('2026-01-01T00:00:00Z');
const inboxes = Object.fromEntries(Object.values(forms).map(f => [f.inbox, f.inbox+'@example.org']));
function valid(id) {
  const body = new URLSearchParams();
  for (const f of forms[id].fields.filter(f => f.type !== 'section')) {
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
test('every church form sends one validated message to its configured team', async () => {
  assert.equal(Object.keys(forms).filter(id => !id.startsWith('connect-')).length,35);
  for (const [id,form] of Object.entries(forms)) {
    const {sent,env} = mailbox(), body = valid(id);
    body.set('to','unauthorised@example.org');
    const response = await submit(id,body,env);
    assert.equal(response.status,200,id);
    assert.equal(sent.length,1,id);
    assert.equal(sent[0].to,inboxes[form.inbox],id);
    if (form.fields.some(f=>f.type==='email')) assert.equal(sent[0].replyTo,'visitor@example.org');
    assert(sent[0].text && sent[0].html);
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    assert(routes[id].path);
  }
});
test('new visitors reach their own campus with just a name and email', async () => {
  for (const [campus, inbox] of Object.entries({goldcoast:'pastoral', toowoomba:'toowoomba', philippines:'philippines'})) {
    const id = 'connect-' + campus;
    const { env, sent } = mailbox();
    const body = new URLSearchParams({name:'Sample Visitor', email:'visitor@example.org'});
    assert.equal((await submit(id, body, env)).status, 200);
    assert.equal(sent[0].to, inboxes[inbox]);
    assert.equal(routes[id].path, '/' + campus + '/links');
    body.delete('email');
    assert.equal((await submit(id, body, env)).status, 422);
    assert.equal(sent.length, 1);
  }
});
test('required acknowledgements, optional sharing, choices and escaping are preserved', async () => {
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
test('preview, closed registration, bad origin, rate limits and delivery failures',async()=>{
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
test('a native submission redirects once to a readable receipt',async()=>{
  const {env,sent}=mailbox();
  const response=await submit('toowoomba',valid('toowoomba'),env,{headers:{Accept:'text/html'}});
  assert.equal(response.status,303);
  const receipt=await serve(new Request(new URL(response.headers.get('Location'),base)),env,now);
  assert.match(await receipt.text(),/sent to the church team/);
  assert.equal(sent.length,1);
});
