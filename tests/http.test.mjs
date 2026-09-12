import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {ROOT} from '../src/config.mjs';

test('HTTP integration: sessions, privacy, CSRF, actions, monitoring and static boundaries',async t=>{
  const port=4174,base=`http://127.0.0.1:${port}`;
  const server=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),HAVEN_DB:':memory:'},stdio:['ignore','pipe','pipe'],windowsHide:true});
  t.after(()=>server.kill());
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Test server startup timed out')),10000);server.once('error',reject);server.stdout.on('data',x=>{if(String(x).includes('Haven ready')){clearTimeout(timer);resolve();}});server.once('exit',code=>{clearTimeout(timer);if(code)reject(Error(`Test server exited ${code}`));});});
  let cookie='',csrf='';
  async function request(route,body,extra={}){
    const headers={cookie,...(body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':csrf}),...extra};
    const r=await fetch(base+route,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});
    const c=r.headers.get('set-cookie');if(c)cookie=c.split(';')[0];
    const data=await r.json();return {status:r.status,data,headers:r.headers};
  }
  let b=await request('/api/bootstrap');csrf=b.data.csrf;
  assert.equal(b.data.demo_mode,true);assert.equal(b.data.persona.role,'admin');assert.match(b.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
  await t.test('private files never served and CSP is present',async()=>{
    for(const p of ['/.env','/data/haven.sqlite','/src/config.mjs'])assert.equal((await request(p)).status,404);
    const r=await fetch(base);assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  });
  await t.test('CSRF and foreign origins denied',async()=>{
    assert.equal((await request('/api/simulate',{type:'block_closure'},{'X-CSRF-Token':'incorrect'})).status,403);
    assert.equal((await request('/api/simulate',{type:'block_closure'},{Origin:'https://other.example'})).status,403);
  });
  b=await request('/api/session',{persona_id:'parent'});csrf=b.data.csrf;
  await t.test('parent sees own ledger and cannot access another student or administer',async()=>{
    const self=await request('/api/tool',{name:'payment_summary',args:{}});assert.equal(self.data.data.outstanding,1240000);
    const other=await request('/api/tool',{name:'student_context',args:{student_id:'S002'}});assert.equal(other.data.error.code,'FORBIDDEN');
    assert.equal((await request('/api/students')).status,403);
    assert.equal((await request('/api/simulate',{type:'block_closure',block_id:'B'})).status,403);
    assert.equal((await request('/api/tool',{name:'room_options',args:{role:'admin'}})).data.error.code,'INVALID_ARGUMENTS');
  });
  let proposal;
  await t.test('request persists but requires admin to execute',async()=>{
    proposal=(await request('/api/proposals',{kind:'transfer',room_id:'D101',reason:'Request an accessible alternative room.'})).data.data;
    assert.equal(proposal.status,'pending');
    assert.equal((await request(`/api/proposals/${proposal.id}/decision`,{approve:true})).status,403);
    assert.equal((await request('/api/tool',{name:'student_context',args:{}})).data.data.room.id,'B101');
  });
  b=await request('/api/session',{persona_id:'admin'});csrf=b.data.csrf;
  await t.test('approval creates a real transfer, second approval is idempotent',async()=>{
    assert.equal((await request(`/api/proposals/${proposal.id}/decision`,{approve:'yes'})).status,400);
    const r=await request(`/api/proposals/${proposal.id}/decision`,{approve:true});assert.equal(r.data.moved,1);
    assert.equal((await request(`/api/proposals/${proposal.id}/decision`,{approve:true})).data.already_executed,true);
  });
  await t.test('live closure is persisted and monitor reacts',async()=>{
    assert.equal((await request('/api/simulate',{type:'block_closure',block_id:'B'})).status,200);
    const r=await request('/api/tool',{name:'campus_status',args:{section:'capacity'}});
    assert.equal(r.data.data.totals.occupied,95);assert.equal(r.data.data.totals.usable_capacity,88);assert.equal(r.data.data.totals.displaced,27);
    assert.ok((await request('/api/dashboard')).data.monitor);
  });
  await t.test('notifications distinguish recorded notices and unsent drafts',async()=>{
    b=await request('/api/session',{persona_id:'parent'});csrf=b.data.csrf;
    const d=(await request('/api/dashboard')).data;
    assert.ok(d.notifications.length>=2);assert.ok(d.notifications.every(n=>n.student_id==='S001'));
    assert.ok(d.notifications.some(n=>n.channel==='external_draft'&&n.status==='draft'));
  });
});
