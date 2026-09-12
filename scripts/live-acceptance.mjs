import fs from 'node:fs';
import path from 'node:path';
import {createDatabase} from '../src/db.mjs';
import {runAgent} from '../src/agent.mjs';
import {ROOT} from '../src/config.mjs';
import * as domain from '../src/domain.mjs';

const db=createDatabase(':memory:');
const ctx=db.prepare("SELECT * FROM personas WHERE id='parent'").get();
function audit(name,result){
  const failures=[],answer=(result.answer||'').normalize('NFKC').replace(/[\u2010-\u2015]/g,'-'),trace=result.trace.filter(t=>t.result.ok),text=JSON.stringify(trace.map(t=>t.result.data));
  const expect=(condition,label)=>{if(!condition)failures.push(label);};
  const matched=domain.roomOptions(db,ctx),payment=domain.paymentSummary(db,ctx),capacity=domain.capacity(db),student=domain.studentContext(db,ctx),feedback=domain.feedbackTrend(db,student.room.block_id);
  if(name==='payment'){expect(answer.includes((payment.outstanding/100).toLocaleString('en-IN')),'Outstanding amount missing or wrong');expect(!/penalt/i.test(answer),'Unsupported penalty claim');}
  if(name==='room_availability'){expect(answer.includes(matched.recommended.id),'Recommended room missing or wrong');expect(new RegExp('\\b'+matched.campus_usable_vacant_beds+'\\b').test(answer),'Campus vacancy total missing');expect(!/budget\s*₹?21,000/i.test(answer),'Room fee confused with student budget');}
  if(name==='occupancy')for(const b of capacity.blocks){expect(new RegExp('Block\\s*'+b.id+'\\b','i').test(answer)||answer.includes(b.name),'Missing block '+b.id);expect(answer.includes(b.student_warden_ratio+':1'),'Wrong students-to-assigned-warden ratio for '+b.id);}
  if(name==='facilities')for(const term of [/wi-?fi/i,/water/i,/electricity/i,/laundry/i,/study/i])expect(term.test(answer),'Missing facility '+term);
  if(name==='warden')expect(answer.includes(student.wardens[0].name.split(' ').at(-1)),'Responsible warden missing');
  if(name==='safety')for(const term of [/cctv/i,/guard/i,/entry/i])expect(term.test(answer),'Missing security evidence '+term);
  if(name==='leave_policy')expect(trace.some(t=>t.name==='search_policies'&&t.result.data.matches.some(m=>/leave/i.test(m.section))),'No retrieved leave policy');
  if(name==='food_feedback'){expect(answer.includes(String(feedback.current.negative_pct))||answer.includes(feedback.current.negative+'/'+feedback.current.responses),'Current feedback figures missing');if(/percentage.point|point (?:increase|rise|drop)/i.test(answer))expect(!answer.includes('45.9'),'Difference calculated from rounded percentages');}
  if(name==='room_problem'){expect(trace.some(t=>t.name==='room_options')&&trace.some(t=>['student_context','issue_analysis'].includes(t.name)),'Room issue and alternatives both need evidence');expect(answer.includes(matched.recommended.id),'Eligible alternative missing');}
  if(name==='serious_issues'){expect(/water/i.test(answer)&&(/Block\s*B/i.test(answer)||/Maple/i.test(answer)||answer.includes(student.room.id)),'Highest-priority water concerns in child block omitted');expect(!/(?:child|room)[^\n.]{0,70}\bnot\b[^\n.]{0,25}affected|none[^\n.]{0,85}(?:child|room)/i.test(answer),'Recorded child-room concern incorrectly denied');}
  const policyIds=new Set(trace.filter(t=>t.name==='search_policies').flatMap(t=>t.result.data.matches.map(m=>m.id)));
  for(const m of answer.matchAll(/\bPolicy\s*(\d+)/gi))expect(policyIds.has(Number(m[1])),'Unretrieved policy '+m[1]);
  for(const m of answer.matchAll(/\bextension\s*(\d+)/gi))expect(new RegExp('extension\\s+'+m[1]+'(?!\\d)','i').test(text),'Unrecorded contact extension');
  expect(!(/(?:SMS|email)/i.test(answer)&&/\b(sent|send|delivered|notify|notified|notification|informed)\b/i.test(answer)&&!/(unsent|draft|not sent|does not send|cannot send|no external)/i.test(answer)),'External dispatch not grounded');
  return failures;
}
const cases=[
 ['payment',"How much do I need to pay for my child's hostel and mess this semester, and are there any upcoming payments?",['payment_summary']],
 ['room_availability',"Are rooms available right now, how many beds are vacant, and which hostel would be the best option for my child?",['room_options']],
 ['occupancy',"How many students are currently staying in each hostel block, and what is the student-to-warden ratio?",['campus_status']],
 ['facilities',"What hostel facilities are working right now, such as Wi-Fi, water, electricity, laundry, and study rooms?",['campus_status']],
 ['warden',"Who is the warden responsible for my child's hostel, and what support is available if there is a problem?",['student_context','campus_status']],
 ['safety',"How safe is my child's hostel right now? Are CCTV, security guards, and entry checks working properly?",['campus_status']],
 ['leave_policy',"What are the hostel timings and leave rules, and what approval is needed if my child wants to go home this weekend?",['search_policies']],
 ['food_feedback',"My child says the food quality has gone down. Check the latest feedback and tell me whether this is a common problem.",['issue_analysis']],
 ['room_problem',"My child has a problem with their room. Check their recorded room complaints and compare suitable alternatives. What action would help?",['student_context','room_options']],
 ['serious_issues',"Are any serious hostel complaints or safety issues urgent right now? Is my child affected, and how would parents be informed?",['issue_analysis','campus_status']]
];
const requested=process.argv[2];
const selected=requested?cases.filter(c=>c[0]===requested):cases;
const reportFile=path.join(ROOT,'LIVE_TESTS.json');
let reports=requested&&fs.existsSync(reportFile)?JSON.parse(fs.readFileSync(reportFile,'utf8')).cases:[];
try{
  for(let i=0;i<selected.length;i++){
    const [name,prompt,expected]=selected[i];
    console.log(`Testing live mandatory query: ${name}`);
    const started=new Date().toISOString();
    const r=await runAgent(db,ctx,prompt,{emit:e=>{if(e.type==='tool_result')console.log(`  ${e.name} ${JSON.stringify(e.args)}: ${e.status}`);if(e.type==='provider_status')console.log(`  ${e.label}`);}});
    const actual=r.trace.filter(t=>t.result.ok).map(t=>t.name);
    const tool_smoke_pass=!!r.answer&&expected.some(t=>actual.includes(t));
    const factual_failures=r.answer?audit(name,r):['No completed answer'];
    const passed=tool_smoke_pass&&factual_failures.length===0;
    const record={capability:name,started_at:started,passed,tool_smoke_pass,factual_failures,verification_note:'Automated evidence/claim checks plus separately documented manual review; not a proof that all possible model responses are correct.',model:r.model||null,expected_any_tool:expected,actual_tools:actual,tool_inputs:r.trace.map(t=>({name:t.name,args:t.args,ok:t.result.ok})),answer:r.answer||null,error:r.error||null,total_tokens:r.total_tokens||null,duration_ms:r.duration_ms||null,provenance:'Live Groq model, actual tools, isolated in-memory SQLite seeded with the same fictional data; no mocked model responses.'};
    reports=reports.filter(x=>x.capability!==name);reports.push(record);
    fs.writeFileSync(reportFile,JSON.stringify({updated_at:new Date().toISOString(),cases:reports},null,2));
    console.log(`${passed?'PASS':'FAIL'} ${name}${r.error?': '+r.error.code:''}`);
    if(factual_failures.length)console.log('  Evidence audit: '+factual_failures.join('; '));
    if(i<selected.length-1)await new Promise(r=>setTimeout(r,55000));
  }
}finally{db.close();}
console.log(JSON.stringify({passed:reports.filter(r=>r.passed).length,total:reports.length,report:'LIVE_TESTS.json'}));
if(reports.some(r=>!r.passed))process.exitCode=1;
