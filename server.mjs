import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {ROOT,configuration,AppError,safeError,now} from './src/config.mjs';
import {createDatabase,event} from './src/db.mjs';
import * as domain from './src/domain.mjs';
import {executeTool} from './src/tools.mjs';
import {runAgent} from './src/agent.mjs';

const db=createDatabase(process.env.HAVEN_DB||undefined),port=configuration().port,sessions=new Map();
let lastMonitor=domain.monitor(db),lastMonitorError=null;
const poll=setInterval(()=>{try{lastMonitor=domain.monitor(db);lastMonitorError=null;}catch{lastMonitorError='Monitoring is temporarily unavailable; shown records may be stale.';}},5000);
poll.unref();
const publicDir=path.join(ROOT,'public');
const headers={'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"};
function send(res,status,data) {res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
function getSession(req,res) {
  let sid=req.headers.cookie?.match(/(?:^|;\s*)haven_session=([a-f0-9]{48})(?:;|$)/)?.[1],session=sessions.get(sid);
  if(!session||Date.now()-session.seen>6*3600000) {
    sid=randomBytes(24).toString('hex');session={id:sid,persona:'admin',csrf:randomBytes(24).toString('hex'),seen:Date.now(),history:[],busy:false,lastAgent:0};sessions.set(sid,session);
    res.setHeader('Set-Cookie',`haven_session=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=21600`);
  }
  session.seen=Date.now();
  if(sessions.size>200) for(const [k,s] of sessions) if(Date.now()-s.seen>3600000) sessions.delete(k);
  return session;
}
async function readBody(req) {
  let text='';
  for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>16000) throw new AppError('BODY_TOO_LARGE','Request is too large.',413);}
  try{const data=JSON.parse(text||'{}');if(!data||typeof data!=='object'||Array.isArray(data))throw 0;return data;}catch{throw new AppError('INVALID_JSON','Send a valid JSON object.');}
}
function updateMonitor(){try{lastMonitor=domain.monitor(db);lastMonitorError=null;}catch{lastMonitorError='Monitor evaluation failed. Please refresh.';}}
const server=http.createServer(async(req,res)=>{
  try{
    if(![`127.0.0.1:${port}`,`localhost:${port}`].includes(req.headers.host))throw new AppError('FORBIDDEN','Unsupported host.',403);
    const url=new URL(req.url,`http://127.0.0.1:${port}`),route=url.pathname;
    if(!route.startsWith('/api/')) {
      if(req.method!=='GET'&&req.method!=='HEAD')throw new AppError('METHOD_NOT_ALLOWED','Method not allowed.',405);
      const allowed={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/styles.css':'styles.css','/favicon.svg':'favicon.svg'};
      const name=allowed[route];if(!name)throw new AppError('NOT_FOUND','Page not found.',404);
      const file=path.join(publicDir,name);if(!fs.existsSync(file))throw new AppError('NOT_READY','The application interface is still being prepared.',503);
      const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
      res.writeHead(200,{...headers,'Content-Type':`${types[path.extname(file)]}; charset=utf-8`,'Cache-Control':'no-cache'});return res.end(req.method==='HEAD'?undefined:fs.readFileSync(file));
    }
    const session=getSession(req,res),ctx=db.prepare('SELECT * FROM personas WHERE id=?').get(session.persona);
    if(req.method==='POST') {
      const origin=req.headers.origin;
      if(origin&&!([`http://127.0.0.1:${port}`,`http://localhost:${port}`].includes(origin)))throw new AppError('FORBIDDEN','Cross-origin request denied.',403);
      if(req.headers['x-csrf-token']!==session.csrf)throw new AppError('FORBIDDEN','Session verification failed. Refresh the page.',403);
    }
    if(req.method==='GET'&&route==='/api/health')return send(res,200,{ok:true,key_configured:!!configuration().key,model:configuration().model,monitor:lastMonitor,monitor_error:lastMonitorError});
    if(req.method==='GET'&&route==='/api/bootstrap')return send(res,200,{persona:ctx,csrf:session.csrf,profiles:db.prepare('SELECT id,name,role FROM personas ORDER BY id').all(),demo_mode:true,model:configuration().model,key_configured:!!configuration().key});
    if(req.method==='GET'&&route==='/api/dashboard')return send(res,200,{...domain.dashboard(db,ctx),monitor:lastMonitor,monitor_error:lastMonitorError});
    if(req.method==='GET'&&route==='/api/students'){domain.requireAdmin(ctx);return send(res,200,db.prepare('SELECT s.id,s.name,s.accessible,a.room_id FROM students s LEFT JOIN allocations a ON a.student_id=s.id AND a.ended_at IS NULL ORDER BY s.id').all());}
    if(req.method==='GET'&&/^\/api\/policies\/\d+$/.test(route)) {const p=db.prepare('SELECT * FROM policy_chunks WHERE id=?').get(Number(route.split('/').pop()));if(!p)throw new AppError('NOT_FOUND','Policy passage not found.',404);return send(res,200,p);}
    if(req.method==='POST') {
      const body=await readBody(req);
      if(route==='/api/session') {
        if(session.busy)throw new AppError('BUSY','Wait for the current enquiry to finish before switching profiles.',409);
        if(typeof body.persona_id!=='string'||!db.prepare('SELECT id FROM personas WHERE id=?').get(body.persona_id))throw new AppError('INVALID_PERSONA','Choose an available demonstration profile.');
        session.persona=body.persona_id;session.history=[];session.csrf=randomBytes(24).toString('hex');
        return send(res,200,{csrf:session.csrf,persona:db.prepare('SELECT * FROM personas WHERE id=?').get(session.persona)});
      }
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
server.listen(port,'127.0.0.1',()=>console.log(`Haven ready at http://127.0.0.1:${port}\nLocal demonstration data. API key stays on the server.`));
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?`Port ${port} is in use. Set PORT in .env to another port.`:'Server could not start.');process.exitCode=1;});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{clearInterval(poll);server.close(()=>{db.close();process.exit(0);});});
