import { AppError, safeError } from './config.mjs';
import * as domain from './domain.mjs';

const str = (description,maxLength=160) => ({type:'string',description,maxLength,minLength:1});
const id=str('Known student ID. Omit for the signed-in student or parent.');
const block=str('Block ID A, B, C or D.');
function analyzeIssues(db,ctx,args){let block_id;if(args.scope==='my_block'){const current=domain.studentContext(db,ctx);if(!current.room)throw new AppError('NO_ALLOCATION','No current room is recorded for this student.');block_id=current.room.block_id;}return domain.issueAnalysis(db,ctx,{block_id,category:args.category});}
const definitions = [
  ['student_context','Read the authorized student profile, current room, constraints, complaints and responsible warden.',{student_id:id},[],(db,c,a)=>domain.studentContext(db,c,a.student_id)],
  ['payment_summary','Calculate hostel/mess balance, applied payments, overdue and upcoming installments for the authorized student. Amounts are in paise.',{student_id:id},[],(db,c,a)=>domain.paymentSummary(db,c,a.student_id)],
  ['campus_status','Read ALL blocks in ONE call: capacity, facilities, safety or wardens. Scope includes the signed-in parent/student current block. Capacity includes all occupancy and assigned/on-duty warden ratios. Select that block for personal questions. For personal room suitability use room_options.',{section:{type:'string',enum:['capacity','facilities','safety','wardens','all']}},['section'],(db,c,a)=>domain.campusStatus(db,c,a)],
  ['search_policies','Retrieve real handbook passages for rules, leave, timings, room changes, fees or emergency procedures. Not for current operational facts.',{query:str('Specific policy topic or question.',500)},['query'],(db,c,a)=>domain.searchPolicies(db,a.query)],
  ['issue_analysis','Read campus urgency, child room context, complaint priorities, recurrence and feedback. Use scope my_block for the signed-in child/student feedback, campus for general issues (default). Category filters details; overall campus urgency stays visible.',{scope:{type:'string',enum:['campus','my_block']},category:{type:'string',enum:['water','wifi','electricity','laundry','food','maintenance','safety','security']}},[],analyzeIssues],
  ['room_options','One tool for total campus vacancies AND a personalized best-room/hostel recommendation. Automatically reads recorded student constraints AND preferences; never infer a new preference from the current room. Returns scores/exclusions. No preceding profile/capacity call is needed for availability alone. Does not allocate.',{student_id:id},[],(db,c,a)=>domain.roomOptions(db,c,a)],
  ['plan_relocation','Admin only: calculate a block relocation plan with reserved candidate beds and explicit unmet need. Does not move anyone.',{block_id:block},['block_id'],(db,c,a)=>domain.planRelocation(db,c,a.block_id)],
  ['propose_action','Prepare a saved pending action when requested. TRANSFER moves one student to destination room_id. RELOCATION evacuates an unavailable SOURCE block_id, never a destination; admin-only. Maintenance/escalation needs complaint_id; leave needs dates. Approval is separate and unavailable.',{kind:{type:'string',enum:['transfer','relocation','maintenance','escalation','leave']},student_id:id,room_id:str('Chosen eligible destination room ID, required for transfer.'),block_id:block,complaint_id:{type:'integer',minimum:1},reason:str('Concise user-safe reason grounded in retrieved evidence.',1500),departure:str('Departure YYYY-MM-DD, required for leave.'),return_date:str('Return YYYY-MM-DD, required for leave.')},['kind','reason'],(db,c,a)=>domain.proposeAction(db,c,a)],
  ['submit_complaint','Record a complaint only when the user asks to submit/report it; safety severity floors are deterministic. Does not mark it repaired.',{student_id:id,category:{type:'string',enum:['water','wifi','electricity','laundry','food','maintenance','safety','security']},description:str('User-provided issue description, at least 10 characters.',2000),affected_count:{type:'integer',minimum:1,maximum:120}},['category','description'],(db,c,a)=>domain.submitComplaint(db,c,a)]
];
export const registry = new Map(definitions.map(([name,description,properties,required,handler])=>[name,{schema:{type:'function',function:{name,description,parameters:{type:'object',properties,required,additionalProperties:false}}},handler}]));
export const toolSchemas=ctx=>[...registry.values()].filter(t=>ctx.role==='admin'||t.schema.function.name!=='plan_relocation').map(t=>{const schema=structuredClone(t.schema);if(ctx.role!=='admin'&&schema.function.name==='propose_action')schema.function.parameters.properties.kind.enum=schema.function.parameters.properties.kind.enum.filter(k=>k!=='relocation');return schema;});
export function validate(schema,value) {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new AppError('INVALID_ARGUMENTS','Tool arguments must be a JSON object.');
  for(const k of Object.keys(value)) if(!(k in schema.properties)) throw new AppError('INVALID_ARGUMENTS',`Unexpected argument: ${k.slice(0,40)}.`);
  for(const k of schema.required||[]) if(!(k in value)) throw new AppError('INVALID_ARGUMENTS',`Missing required argument: ${k}.`);
  for(const [k,v] of Object.entries(value)) {
    const p=schema.properties[k];
    if(p.type==='string'&&(typeof v!=='string'||v.length<(p.minLength||0)||v.length>(p.maxLength||4000))) throw new AppError('INVALID_ARGUMENTS',`Invalid text for ${k}.`);
    if(p.type==='integer'&&(!Number.isSafeInteger(v)||v<(p.minimum??-Infinity)||v>(p.maximum??Infinity))) throw new AppError('INVALID_ARGUMENTS',`Invalid number for ${k}.`);
    if(p.enum&&!p.enum.includes(v)) throw new AppError('INVALID_ARGUMENTS',`Unsupported ${k}.`);
  }
  return value;
}
export function executeTool(db,ctx,name,args) {
  try {
    const tool=registry.get(name);
    if(!tool) throw new AppError('UNKNOWN_TOOL','This tool is not available.');
    validate(tool.schema.function.parameters,args);
    const data=tool.handler(db,ctx,args);
    if(!data||typeof data!=='object') throw new AppError('INVALID_TOOL_OUTPUT','The tool returned an invalid result.',500);
    JSON.stringify(data);
    return {ok:true,data};
  } catch(e) {return {ok:false,error:safeError(e)};}
}
const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>o&&k in o).map(k=>[k,o[k]]));
const displayMoney=value=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(value/100);
export function compactResult(name,result) {
  if(!result.ok) return result;
  const d=result.data;
  let data=d;
  if(name==='room_options') data={...pick(d,['student_id','current_room','constraints','candidate_count','campus_usable_vacant_beds','available_eligible_beds','method']),recorded_student_budget:displayMoney(d.constraints.budget),recommended_room_id:d.recommended?.id||null,fee_unit:'integer paise',ranked_by:'score descending, room ID tie-break',returned_count:Math.min(5,d.candidates.length),truncated:d.candidates.length>5,candidates:d.candidates.slice(0,5).map(r=>({...pick(r,['id','block_id','hostel_name','floor','accessible','fee','available','score','score_breakdown','matched_preferences']),semester_room_fee:displayMoney(r.fee)})),rejected:d.considered.filter(r=>!r.eligible).map(r=>({room:r.id,reasons:r.rejected_reasons})),as_of:d.as_of};
  if(name==='payment_summary') data={...d,display:{total_charged:displayMoney(d.total_charged),total_paid:displayMoney(d.total_paid),outstanding:displayMoney(d.outstanding),overdue:displayMoney(d.overdue)},charges:d.charges.map(c=>({...c,display_outstanding:displayMoney(c.outstanding),display_paid:displayMoney(c.paid)}))};
  if(name==='student_context') data={...d,wardens:d.wardens.map(w=>({...w,staff_role:'warden, not a security guard'})),room:d.room?pick(d.room,['id','block_id','block_name','hostel_name','usable','occupied','capacity','floor','accessible']):null,complaints:d.complaints.slice(0,4),complaint_total:d.complaints.length,complaints_truncated:d.complaints.length>4};
  if(name==='campus_status') data={...d,blocks:d.blocks?.map(b=>pick(b,['id','name','hostel_name','status','occupied','physical_capacity','usable_capacity','available','displaced','occupancy_pct','pressure','assigned_wardens','on_duty_wardens','student_warden_ratio','on_duty_ratio'])),facilities:d.facilities?.map(o=>pick(o,['block_id','kind','status','observed_at','stale','effective_status'])),safety:d.safety?.map(s=>({...pick(s,['block_id','level','issues','open_safety_complaints','incident_evidence','freshness','caveat']),checks:s.checks.map(o=>pick(o,['kind','status','observed_at','stale','effective_status','invalid_timestamp']))}))};
  if(name==='campus_status'&&data.blocks)data.blocks=data.blocks.map(b=>({...b,ratio_format:'students : wardens',assigned_ratio_display:b.student_warden_ratio===null?'No assigned warden':`${b.student_warden_ratio}:1 students per assigned warden`,on_duty_ratio_display:b.on_duty_ratio===null?'No on-duty warden':`${b.on_duty_ratio}:1 students per on-duty warden`}));
  if(name==='campus_status'&&data.safety)data.guard_evidence_limit='Only guard service status is recorded. No guard names or headcount are recorded. Wardens are not security guards.';
  if(name==='issue_analysis') data={...d,complaints:d.complaints.slice(0,5).map(c=>pick(c,['id','student_id','block_id','category','description','band','priority_score','waiting_hours','status'])),patterns:['room','block','hostel','facility'].flatMap(level=>d.patterns.filter(p=>p.level===level).slice(0,1).map(p=>pick(p,['level','location','category','count','open_count','distinct_reporters','potentially_affected_residents','current_7_days','previous_7_days','severity','recommendation','caveat']))),detail_note:'Top five complaints and top pattern per location level. Full evidence is in Incident center.'};
  if(name==='search_policies') data={...d,matches:d.matches.slice(0,3)};
  if(name==='plan_relocation') data={...d,moves:d.moves.slice(0,3),unplaced:d.unplaced.slice(0,3),detail_note:'Only the first three moves and unmet cases are shown here. Counts cover the FULL plan. propose_action relocation recomputes and persists the full plan for human review.'};
  if(name==='propose_action') data={...d,payload:{...d.payload,moves:d.payload.moves?.slice(0,5),unplaced:d.payload.unplaced?.slice(0,3)}};
  return {ok:true,data};
}
