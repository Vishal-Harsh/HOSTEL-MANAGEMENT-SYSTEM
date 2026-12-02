import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes,createHash} from 'node:crypto';
import {ROOT,configuration,AppError,safeError,now} from './src/config.mjs';
import {createDatabase,event} from './src/db.mjs';
import * as domain from './src/domain.mjs';
import {executeTool} from './src/tools.mjs';
import {runAgent} from './src/agent.mjs';
import {createPortal} from './src/portal.mjs';
import {createPortalOperations} from './src/portal-operations.mjs';
import {createPortalAssistant} from './src/portal-assistant.mjs';
import {portalRuntime,createPortalThrottle} from './src/portal-runtime.mjs';
import {createPortalPayments} from './src/portal-payments.mjs';

const port=configuration().port,runtime=portalRuntime(port),throttle=createPortalThrottle();
const db=createDatabase(process.env.HAVEN_DB||undefined,{demo:!runtime.production}),sessions=new Map(),portal=createPortal(db);
const operations=createPortalOperations(db,portal);
const askHaven=createPortalAssistant(portal,operations);
const payments=createPortalPayments(db,portal);
const operationWrites=new Map([
  ['/api/portal/admissions/decision',operations.decide],
  ['/api/portal/attendance',operations.markAttendance],
  ['/api/portal/facilities',operations.saveFacility],
  ['/api/portal/fees',operations.createFee],
  ['/api/portal/fees/payment',operations.recordPayment],
  ['/api/portal/students/import',operations.importRoster]
]);
let lastMonitor=runtime.production?null:domain.monitor(db),lastMonitorError=null;
const poll=runtime.production?null:setInterval(updateMonitor,5000);
poll?.unref();
const maintenance=setInterval(()=>{
  const time=Date.now();
  for(const [id,session] of sessions) if(time-session.seen>3600000) sessions.delete(id);
  try {
    db.prepare('DELETE FROM portal_sessions WHERE expires_at<=?').run(now());
    db.prepare('DELETE FROM portal_otp_challenges WHERE created_at<=?').run(new Date(time-86400000).toISOString());
  } catch { console.error('Haven could not clear expired authentication records.'); }
},60000);
maintenance.unref();
const publicDir=path.join(ROOT,'public');
const headers={'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"};
if(runtime.production)headers['Strict-Transport-Security']='max-age=31536000';
function send(res,status,data) {res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
function newSession() {
  return {id:randomBytes(24).toString('hex'),persona:null,displayName:null,authenticated:false,csrf:randomBytes(24).toString('hex'),seen:Date.now(),history:[],busy:false,lastAgent:0};
}
function setSession(res, session) {
  if(sessions.size>=10000) sessions.delete(sessions.keys().next().value);
  sessions.set(session.id,session);
  const secure=runtime.production?'; Secure':'';
  res.setHeader('Set-Cookie',`haven_session=${session.id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=21600${secure}`);
}
function getSession(req,res) {
  const sid=req.headers.cookie?.match(/(?:^|;\s*)haven_session=([a-f0-9]{48})(?:;|$)/)?.[1];
  let session=sessions.get(sid);
  if(!session&&sid) {
    const saved=db.prepare('SELECT account_id,tenant_id,membership_id,csrf,expires_at FROM portal_sessions WHERE token_hash=?').get(createHash('sha256').update(sid).digest('hex'));
    if(saved&&Date.parse(saved.expires_at)>Date.now()) {
      session={...newSession(),id:sid,csrf:saved.csrf};
      if(sessions.size>=10000) sessions.delete(sessions.keys().next().value);
      sessions.set(sid,session);
    }
  }
  if(!session||Date.now()-session.seen>6*3600000) {
    session=newSession();
    setSession(res,session);
  }
  session.seen=Date.now();
  return session;
}
async function readBytes(req,limit=16000) {
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>limit) throw new AppError('BODY_TOO_LARGE','Request is too large.',413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks,size);
}
async function readBody(req) {
  const text=(await readBytes(req)).toString('utf8');
  try{const data=JSON.parse(text||'{}');if(!data||typeof data!=='object'||Array.isArray(data))throw 0;return data;}catch{throw new AppError('INVALID_JSON','Send a valid JSON object.');}
}
function updateMonitor(){try{lastMonitor=domain.monitor(db);lastMonitorError=null;}catch{lastMonitorError='Monitor evaluation failed. Please refresh.';}}
const server=http.createServer({requestTimeout:30000,headersTimeout:10000},async(req,res)=>{
  try{
    if(!runtime.allowedHosts.has(req.headers.host?.toLowerCase()))throw new AppError('FORBIDDEN','Unsupported host.',403);
    const url=new URL(req.url,`http://127.0.0.1:${port}`),route=url.pathname;
    if(runtime.production && ((route.startsWith('/api/') && !route.startsWith('/api/portal/')) || route==='/app.js' || route==='/styles.css'))throw new AppError('NOT_FOUND','Endpoint not found.',404);
    if(!route.startsWith('/api/')) {
      if(req.method!=='GET'&&req.method!=='HEAD')throw new AppError('METHOD_NOT_ALLOWED','Method not allowed.',405);
      const allowed={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/styles.css':'styles.css','/portal.js':'portal.js','/portal.css':'portal.css','/favicon.svg':'favicon.svg'};
      const name=allowed[route];if(!name)throw new AppError('NOT_FOUND','Page not found.',404);
      const file=path.join(publicDir,name);if(!fs.existsSync(file))throw new AppError('NOT_READY','The application interface is still being prepared.',503);
      const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
      res.writeHead(200,{...headers,'Content-Type':`${types[path.extname(file)]}; charset=utf-8`,'Cache-Control':'no-cache'});return res.end(req.method==='HEAD'?undefined:fs.readFileSync(file));
    }
    if(req.method==='GET'&&route==='/api/portal/health') {
      try {
        db.prepare('SELECT id FROM portal_tenants LIMIT 1').get();
        return send(res,200,{ok:true});
      } catch { return send(res,503,{ok:false}); }
    }
    if(req.method==='POST'&&route==='/api/portal/payments/razorpay/webhook') {
      payments.receive(await readBytes(req,128000),req.headers['x-razorpay-signature']);
      return send(res,200,{ok:true});
    }
    if(req.method==='POST') {
      const origin=req.headers.origin;
      if(origin&&!runtime.allowedOrigins.has(origin))throw new AppError('FORBIDDEN','Cross-origin request denied.',403);
    }
    const address=runtime.clientAddress(req);
    if(req.method==='GET'&&route==='/api/portal/bootstrap')throttle('bootstrap',address,90,60000);
    const session=getSession(req,res),ctx=session.authenticated?db.prepare('SELECT * FROM personas WHERE id=?').get(session.persona):null;
    if(req.method==='POST') {
      if(req.headers['x-csrf-token']!==session.csrf)throw new AppError('FORBIDDEN','Session verification failed. Refresh the page.',403);
      if(['/api/portal/admin/register','/api/portal/student/join','/api/portal/login'].includes(route))throttle('otp-send',address,18,600000);
      if(['/api/portal/otp/verify','/api/portal/login/verify'].includes(route))throttle('otp-verify',address,45,600000);
      if(route==='/api/portal/admissions')throttle('admissions',address,20,600000);
      if(route==='/api/portal/assistant')throttle('assistant',address,30,60000);
      if(route.startsWith('/api/portal/payments/'))throttle('payments',address,60,60000);
    }
    if(req.method==='GET'&&route==='/api/health')return send(res,200,{ok:true,key_configured:!!configuration().key,model:configuration().model,monitor:lastMonitor,monitor_error:lastMonitorError});
    if(req.method==='GET'&&route==='/api/portal/bootstrap') {
      const profile=portal.profile(session);
      return send(res,200,{authenticated:!!profile,profile,csrf:session.csrf,assistant_enabled:process.env.PORTAL_AI_ENABLED==='1',upi_enabled:payments.available(profile)});
    }
    if(req.method==='GET'&&route==='/api/portal/roster')return send(res,200,{students:portal.roster(session)});
    if(req.method==='GET'&&route==='/api/portal/support')return send(res,200,{requests:portal.support(session)});
    if(req.method==='GET'&&route==='/api/portal/operations')return send(res,200,operations.dashboard(session));
    if(req.method==='GET'&&route==='/api/bootstrap')return send(res,200,{authenticated:session.authenticated,persona:ctx,display_name:session.displayName,csrf:session.csrf,demo_mode:true,model:configuration().model,key_configured:!!configuration().key});
    if(req.method==='GET'&&!session.authenticated)throw new AppError('UNAUTHORIZED','Sign in to the Haven demonstration first.',401);
    if(req.method==='GET'&&route==='/api/dashboard')return send(res,200,{...domain.dashboard(db,ctx),monitor:lastMonitor,monitor_error:lastMonitorError});
    if(req.method==='GET'&&route==='/api/students'){domain.requireAdmin(ctx);return send(res,200,db.prepare('SELECT s.id,s.name,s.accessible,a.room_id FROM students s LEFT JOIN allocations a ON a.student_id=s.id AND a.ended_at IS NULL ORDER BY s.id').all());}
    if(req.method==='GET'&&/^\/api\/policies\/\d+$/.test(route)) {const p=db.prepare('SELECT * FROM policy_chunks WHERE id=?').get(Number(route.split('/').pop()));if(!p)throw new AppError('NOT_FOUND','Policy passage not found.',404);return send(res,200,p);}
    if(req.method==='POST') {
      const body=await readBody(req);
      if(route==='/api/portal/payments/upi')return send(res,200,await payments.checkout(session,body));
      if(route==='/api/portal/payments/upi/status')return send(res,200,await payments.checkout(session,body,{checkOnly:true}));
      if(route==='/api/portal/assistant')return send(res,200,await askHaven(session,body));
      if(route==='/api/portal/admissions')return send(res,201,operations.apply(body));
      const operation=operationWrites.get(route);
      if(operation)return send(res,200,operation(session,body));
      if(route==='/api/portal/admin/register')return send(res,200,await portal.beginAdmin(session,body));
      if(route==='/api/portal/student/join')return send(res,200,await portal.beginStudent(session,body));
      if(route==='/api/portal/login')return send(res,200,await portal.beginLogin(session,body));
      if(route==='/api/portal/otp/verify'||route==='/api/portal/login/verify') {
        const nextSession=newSession();
        const result=route==='/api/portal/otp/verify'?portal.verify(session,nextSession,body):portal.verifyLogin(session,nextSession,body);
        if(result.workspaces)return send(res,200,result);
        sessions.delete(session.id);
        setSession(res,nextSession);
        return send(res,200,result);
      }
      if(route==='/api/portal/students')return send(res,201,portal.addStudent(session,body));
      if(route==='/api/portal/support')return send(res,201,portal.createSupport(session,body));
      if(route==='/api/portal/support/update')return send(res,200,portal.updateSupport(session,body));
      if(route==='/api/portal/logout'){portal.logout(session);return send(res,200,{authenticated:false,csrf:session.csrf});}
      if(route==='/api/login') {
        if(typeof body.id!=='string'||typeof body.password!=='string'||body.id.trim().toLowerCase()!=='harsh'||body.password!=='1234')throw new AppError('INVALID_CREDENTIALS','Use the demo ID and password shown on this page.',401);
        session.persona='parent';session.displayName='Harsh';session.authenticated=true;session.history=[];session.csrf=randomBytes(24).toString('hex');
        return send(res,200,{authenticated:true,display_name:session.displayName,persona:db.prepare('SELECT * FROM personas WHERE id=?').get(session.persona),csrf:session.csrf,key_configured:!!configuration().key});
      }
      if(route==='/api/logout') {
        if(session.busy)throw new AppError('BUSY','Wait for the current enquiry to finish before signing out.',409);
        session.persona=null;session.displayName=null;session.authenticated=false;session.history=[];session.csrf=randomBytes(24).toString('hex');
        return send(res,200,{authenticated:false,csrf:session.csrf});
      }
      if(!session.authenticated)throw new AppError('UNAUTHORIZED','Sign in to the Haven demonstration first.',401);
      if(route==='/api/agent') {
        if(session.busy)throw new AppError('BUSY','An enquiry is already running in this session.',409);
        if(Date.now()-session.lastAgent<1500)throw new AppError('RATE_LIMITED','Wait a moment before another enquiry.',429);
        if(typeof body.message!=='string'||body.message.length<2||body.message.length>2000)throw new AppError('INVALID_INPUT','Enter a question between 2 and 2,000 characters.');
        session.busy=true;session.lastAgent=Date.now();
        res.writeHead(200,{...headers,'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store'});
        try {
          if(body.fresh)session.history=[];
          const result=await runAgent(db,ctx,body.message,{history:session.history,emit:e=>{if(!res.destroyed)res.write(JSON.stringify(e)+'\n');}});
          if(result.answer)session.history=[...session.history,{role:'user',content:body.message},{role:'assistant',content:result.answer}].slice(-6);
          updateMonitor();
        }finally{session.busy=false;res.end();}
        return;
      }
      if(route==='/api/tool') {if(typeof body.name!=='string')throw new AppError('INVALID_INPUT','Tool name required.');return send(res,200,executeTool(db,ctx,body.name,body.args||{}));}
      if(route==='/api/proposals') {const result=executeTool(db,ctx,'propose_action',body);updateMonitor();return send(res,result.ok?200:400,result);}
      if(/^\/api\/proposals\/\d+\/decision$/.test(route)) {
        if(typeof body.approve!=='boolean'||('guardian_ack'in body&&typeof body.guardian_ack!=='boolean'))throw new AppError('INVALID_INPUT','An explicit approval decision is required.');
        const result=domain.executeProposal(db,ctx,Number(route.split('/')[3]),body);updateMonitor();return send(res,200,result);
      }
      if(route==='/api/complaints') {const result=executeTool(db,ctx,'submit_complaint',body);updateMonitor();return send(res,result.ok?200:400,result);}
      if(/^\/api\/complaints\/\d+\/resolve$/.test(route)) {
        domain.requireAdmin(ctx);const id=Number(route.split('/')[3]),c=db.prepare('SELECT * FROM complaints WHERE id=?').get(id);
        if(!c)throw new AppError('NOT_FOUND','Complaint not found.',404);
        db.prepare("UPDATE complaints SET status='resolved',resolved_at=? WHERE id=?").run(now(),id);event(db,'complaint_resolved',ctx.id,`Complaint #${id} marked resolved by the administrator.`,{complaint_id:id});updateMonitor();return send(res,200,{id,status:'resolved'});
      }
      if(route==='/api/simulate') {const result=domain.simulate(db,ctx,body.type,body.block_id||'B');updateMonitor();return send(res,200,result);}
    }
    throw new AppError('NOT_FOUND','Endpoint not found.',404);
  }catch(e){if(!res.headersSent)send(res,e.status||503,{error:safeError(e)});else res.end();}
});
server.listen(port,runtime.bind,()=>console.log(`Haven ready at ${runtime.production?runtime.publicOrigin:`http://${runtime.bind==='::1'?'[::1]':runtime.bind}:${port}`}`));
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?`Port ${port} is in use. Set PORT in .env to another port.`:'Server could not start.');process.exitCode=1;});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{clearInterval(poll);clearInterval(maintenance);server.close(()=>{db.close();process.exit(0);});});
