import { AppError, now } from './config.mjs';
import { transaction, event, settings } from './db.mjs';

const bands = { 4:'critical', 3:'high', 2:'medium', 1:'low' };
const essential = ['water','electricity','safety','security'];
const days = n => n * 86400000;
export const requireAdmin = ctx => { if (ctx.role !== 'admin') throw new AppError('FORBIDDEN','This action requires an administrator.',403); };
export function studentId(db, ctx, id) {
  const target = id || ctx.student_id;
  if (!target) throw new AppError('STUDENT_REQUIRED','Select or provide a student ID.');
  if (ctx.role !== 'admin' && target !== ctx.student_id) throw new AppError('FORBIDDEN','You can only access your own or your linked child’s records.',403);
  if (!db.prepare('SELECT id FROM students WHERE id=?').get(target)) throw new AppError('NOT_FOUND','Student not found.',404);
  return target;
}
export function roomRows(db) {
  return db.prepare(`SELECT r.*,b.name block_name,b.status block_status,h.name hostel_name,h.id hostel_id,h.eligibility,
    COUNT(a.id) occupied FROM rooms r JOIN blocks b ON b.id=r.block_id JOIN hostels h ON h.id=b.hostel_id
    LEFT JOIN allocations a ON a.room_id=r.id AND a.ended_at IS NULL GROUP BY r.id ORDER BY r.id`).all().map(r=>({
      ...r,usable:r.status==='available'&&r.block_status==='available',
      vacant:Math.max(0,r.capacity-r.occupied),available:r.status==='available'&&r.block_status==='available'?Math.max(0,r.capacity-r.occupied):0,
      occupancy_pct:Math.round(r.occupied/r.capacity*100)
    }));
}
export function studentContext(db,ctx,id) {
  const sid=studentId(db,ctx,id);
  const student=db.prepare('SELECT * FROM students WHERE id=?').get(sid);
  const allocation=db.prepare('SELECT * FROM allocations WHERE student_id=? AND ended_at IS NULL').get(sid);
  const room=allocation?roomRows(db).find(r=>r.id===allocation.room_id):null;
  const wardens=room?db.prepare('SELECT * FROM wardens WHERE block_id=? ORDER BY on_duty DESC,id').all(room.block_id):[];
  return {student,allocation:allocation||null,room,wardens,complaints:db.prepare('SELECT id,room_id,category,description,severity,status,created_at FROM complaints WHERE student_id=? ORDER BY created_at DESC LIMIT 8').all(sid).map(c=>({...c,applies_to_current_room:c.room_id===allocation?.room_id})),leave_requests:db.prepare('SELECT * FROM leave_requests WHERE student_id=? ORDER BY id DESC LIMIT 5').all(sid),notifications:db.prepare('SELECT id,title,body,channel,status,created_at FROM notifications WHERE student_id=? ORDER BY id DESC LIMIT 6').all(sid),as_of:now(),source:'SQLite student, allocation, staff and notification records'};
}
export function paymentSummary(db,ctx,id) {
  const sid=studentId(db,ctx,id);
  const today=now().slice(0,10);
  const charges=db.prepare(`SELECT c.*,COALESCE(SUM(p.amount),0) paid FROM charges c LEFT JOIN payments p ON p.charge_id=c.id WHERE c.student_id=? AND c.semester=? GROUP BY c.id ORDER BY c.due_at,c.id`).all(sid,settings(db).semester).map(c=>({...c,outstanding:Math.max(0,c.amount-c.credit-c.paid),overpaid:Math.max(0,c.paid-(c.amount-c.credit)),status:c.amount-c.credit-c.paid<=0?'paid':c.due_at<today?'overdue':'upcoming'}));
  const sum=f=>charges.reduce((s,c)=>s+c[f],0);
  return {student_id:sid,currency:'INR',money_unit:'paise; divide by 100 for rupees',semester:settings(db).semester,ledger_available:charges.length>0,charges,total_charged:sum('amount'),total_credits:sum('credit'),total_paid:sum('paid'),outstanding:sum('outstanding'),overdue:charges.filter(c=>c.status==='overdue').reduce((s,c)=>s+c.outstanding,0),upcoming:charges.filter(c=>c.status==='upcoming'&&c.outstanding>0),as_of:now(),source:'Recorded charges and applied receipts; no payment collected'};
}
export function observations(db,block) {
  const staleHours=settings(db).observation_stale_hours;
  return db.prepare('SELECT * FROM observations'+(block?' WHERE block_id=?':'')+' ORDER BY block_id,kind').all(...(block?[block]:[])).map(o=>{const timestamp=Date.parse(o.observed_at),invalid=!Number.isFinite(timestamp)||timestamp>Date.now()+300000,stale=invalid||Date.now()-timestamp>staleHours*3600000;return {...o,age_hours:invalid?null:Math.max(0,(Date.now()-timestamp)/3600000),stale,invalid_timestamp:invalid,effective_status:stale?'unknown':o.status};});
}
export function safetyFor(db,block) {
  const checks=observations(db,block).filter(o=>['cctv','guards','entry_checks'].includes(o.kind));
  const urgent=db.prepare(`SELECT c.id,c.category,c.severity FROM complaints c JOIN rooms r ON r.id=c.room_id WHERE r.block_id=? AND c.status!='resolved' AND (c.severity=4 OR c.category IN('safety','security'))`).all(block).map(c=>({...c,severity:c.category==='safety'?Math.max(4,c.severity):c.category==='security'?Math.max(3,c.severity):c.severity}));
  const failed=checks.filter(o=>!o.stale&&['unavailable','degraded'].includes(o.status));
  const unknown=checks.length<3||checks.some(o=>o.effective_status==='unknown');
  const level=urgent.some(c=>c.severity===4)?'critical':urgent.length||failed.length?'degraded':unknown?'unknown':'no_recorded_issue';
  return {level,checks,open_safety_complaints:urgent.length,incident_evidence:urgent,issues:failed.map(o=>`${o.kind.replaceAll('_',' ')}: ${o.status}`),freshness:unknown?'Some checks are missing or stale':'Checks are within the configured freshness window',caveat:'Recorded observations only. This is not a guarantee of safety or a live CCTV feed.'};
}
export function capacity(db) {
  const cfg=settings(db),rooms=roomRows(db),wardens=db.prepare('SELECT * FROM wardens').all();
  const blocks=db.prepare('SELECT b.*,h.name hostel_name FROM blocks b JOIN hostels h ON h.id=b.hostel_id ORDER BY b.id').all().map(b=>{
    const rs=rooms.filter(r=>r.block_id===b.id),ws=wardens.filter(w=>w.block_id===b.id),on=ws.filter(w=>w.on_duty).length;
    const physical=rs.reduce((s,r)=>s+r.capacity,0),occupied=rs.reduce((s,r)=>s+r.occupied,0),usable=rs.filter(r=>r.usable).reduce((s,r)=>s+r.capacity,0),available=rs.reduce((s,r)=>s+r.available,0),displaced=rs.filter(r=>!r.usable).reduce((s,r)=>s+r.occupied,0);
    const pct=physical?Math.round(occupied/physical*1000)/10:null;
    const waiting=db.prepare(`SELECT COUNT(*) n FROM students s WHERE NOT EXISTS(SELECT 1 FROM allocations a WHERE a.student_id=s.id AND a.ended_at IS NULL) AND s.arrival_at<=? AND s.preferred_hostel=?`).get(new Date(Date.now()+days(7)).toISOString(),b.hostel_id).n;
    return {...b,physical_capacity:physical,usable_capacity:usable,occupied,available,displaced,occupancy_pct:pct,usable_pressure_pct:usable?Math.round(occupied/usable*1000)/10:null,pressure:rs.some(r=>r.occupied>r.capacity)?'overcrowded':b.status==='unavailable'?'unavailable':pct>=cfg.critical_occupancy?'critical':pct>=cfg.high_occupancy?'high':'normal',wardens:ws,assigned_wardens:ws.length,on_duty_wardens:on,student_warden_ratio:ws.length?Math.round(occupied/ws.length*10)/10:null,on_duty_ratio:on?Math.round(occupied/on*10)/10:null,confirmed_waiting_for_hostel:waiting,overcrowded_rooms:rs.filter(r=>r.occupied>r.capacity).map(r=>r.id)};
  });
  const total=f=>blocks.reduce((s,b)=>s+b[f],0);
  const waiting=db.prepare(`SELECT COUNT(*) n FROM students s WHERE NOT EXISTS(SELECT 1 FROM allocations a WHERE a.student_id=s.id AND a.ended_at IS NULL) AND arrival_at<=?`).get(new Date(Date.now()+days(7)).toISOString()).n;
  const physical=total('physical_capacity'),usable=total('usable_capacity'),occupied=total('occupied');
  const hostels=db.prepare('SELECT * FROM hostels ORDER BY id').all().map(h=>{const bs=blocks.filter(b=>b.hostel_id===h.id);const sum=f=>bs.reduce((s,b)=>s+b[f],0);return {...h,occupied:sum('occupied'),physical_capacity:sum('physical_capacity'),usable_capacity:sum('usable_capacity'),available:sum('available'),displaced:sum('displaced'),occupancy_pct:sum('physical_capacity')?Math.round(sum('occupied')/sum('physical_capacity')*1000)/10:null};});
  const demand=db.prepare(`SELECT s.*,a.room_id FROM students s LEFT JOIN allocations a ON a.student_id=s.id AND a.ended_at IS NULL LEFT JOIN rooms r ON r.id=a.room_id LEFT JOIN blocks b ON b.id=r.block_id WHERE (a.id IS NULL AND s.arrival_at<=?) OR r.status='unavailable' OR b.status='unavailable'`).all(new Date(Date.now()+days(7)).toISOString());
  const remaining=Object.fromEntries(rooms.map(r=>[r.id,r.available]));
  const eligible=(s,r)=>r.usable&&r.available>0&&(r.eligibility==='any'||r.eligibility===s.eligibility)&&(!s.accessible||r.accessible)&&r.fee<=s.budget;
  const demandOrder=demand.map(s=>({...s,options:rooms.filter(r=>eligible(s,r)).reduce((sum,r)=>sum+r.available,0)})).sort((a,b)=>b.accessible-a.accessible||a.options-b.options||a.arrival_at.localeCompare(b.arrival_at)||a.id.localeCompare(b.id));
  let unmet=0;
  for(const s of demandOrder){const room=rooms.filter(r=>remaining[r.id]>0&&eligible(s,r)).sort((a,b)=>(b.hostel_id===s.preferred_hostel)-(a.hostel_id===s.preferred_hostel)||a.id.localeCompare(b.id))[0];if(room)remaining[room.id]--;else unmet++;}
  for(const h of hostels){h.confirmed_arrivals=demand.filter(s=>!s.room_id&&s.preferred_hostel===h.id).length;h.projected_shortage=Math.max(0,h.occupied+h.confirmed_arrivals-h.usable_capacity);}
  return {blocks,hostels,rooms,totals:{students:db.prepare('SELECT COUNT(*) n FROM students').get().n,occupied,physical_capacity:physical,usable_capacity:usable,available:total('available'),displaced:total('displaced'),occupancy_pct:physical?Math.round(occupied/physical*1000)/10:null,usable_pressure_pct:usable?Math.round(occupied/usable*1000)/10:null,confirmed_arrivals:waiting,projected_shortage:Math.max(0,occupied+waiting-usable),eligibility_shortage:unmet,demand_matching_method:'Constrained-first heuristic over displaced residents and confirmed arrivals; not a guaranteed global optimum.',overcrowded_rooms:rooms.filter(r=>r.occupied>r.capacity).length},thresholds:{high:cfg.high_occupancy,critical:cfg.critical_occupancy,overcrowded:'occupied > physical capacity'},as_of:now(),source:'Active allocations and room/block records; allocation count is not physical presence'};
}
export function campusStatus(db,ctx,{block_id,section='all'}={}) {
  if(block_id&&!db.prepare('SELECT id FROM blocks WHERE id=?').get(block_id)) throw new AppError('NOT_FOUND','Block not found.',404);
  const ownBlock=ctx.student_id?db.prepare('SELECT r.block_id FROM allocations a JOIN rooms r ON r.id=a.room_id WHERE a.student_id=? AND a.ended_at IS NULL').get(ctx.student_id)?.block_id:null;
  if(ctx.role!=='admin') {
    if(!ownBlock&&block_id) throw new AppError('NO_ALLOCATION','No current block is recorded for this student.');
    if(block_id&&block_id!==ownBlock) throw new AppError('FORBIDDEN','You can only view details for your current block.',403);
    block_id=ownBlock||'__no_current_block__';
  }
  const cap=capacity(db),bs=block_id?cap.blocks.filter(b=>b.id===block_id):cap.blocks;
  const result={as_of:now(),source:'Current SQLite records',sample_data:true,scope:{requested_block_id:block_id||null,returned_block_ids:bs.map(b=>b.id),block_count:bs.length,totals_scope:'campus',authorized_student_id:ctx.student_id||null,authorized_student_block_id:ownBlock||null}};
  if(['all','capacity'].includes(section)) {result.totals=cap.totals;result.blocks=bs;result.hostels=ctx.role==='admin'?cap.hostels:cap.hostels.filter(h=>h.id===bs[0]?.hostel_id);result.thresholds=cap.thresholds;}
  if(['all','facilities'].includes(section)) result.facilities=observations(db,block_id).filter(o=>!['cctv','guards','entry_checks'].includes(o.kind));
  if(['all','safety'].includes(section)) result.safety=bs.map(b=>({block_id:b.id,block_name:b.name,...safetyFor(db,b.id)}));
  if(['all','wardens'].includes(section)) result.wardens=bs.flatMap(b=>b.wardens);
  return result;
}
export function complaintRows(db) {
  const cfg=settings(db),rows=db.prepare(`SELECT c.*,r.block_id,b.hostel_id,b.name block_name,s.name student_name FROM complaints c JOIN rooms r ON r.id=c.room_id JOIN blocks b ON b.id=r.block_id JOIN students s ON s.id=c.student_id ORDER BY c.created_at`).all();
  return rows.map(c=>{
    const hours=Math.max(0,(Date.now()-Date.parse(c.created_at))/3600000);
    const related=rows.filter(x=>x.category===c.category&&x.block_id===c.block_id&&Date.now()-Date.parse(x.created_at)<=days(cfg.recurring_window_days));
    const severe=c.category==='safety'?Math.max(4,c.severity):c.category==='security'?Math.max(3,c.severity):c.severity;
    const factors={waiting:Math.min(100,hours/72*100),impact:Math.min(100,c.affected_count/20*100),safety:['safety','security'].includes(c.category)?100:0,recurrence:Math.min(100,(related.length-1)/4*100),essential:essential.includes(c.category)?100:0};
    const score=Math.round(Object.entries(factors).reduce((s,[k,v])=>s+v*cfg.priority_weights[k],0));
    return {...c,severity:severe,band:bands[severe],waiting_hours:Math.round(hours*10)/10,priority_score:score,priority_factors:factors,recurrence_count:related.length,requires_immediate_attention:severe===4,overdue:hours>24&&c.status!=='resolved'};
  }).sort((a,b)=>b.severity-a.severity||b.priority_score-a.priority_score||a.created_at.localeCompare(b.created_at)||a.id-b.id);
}
export function patterns(db,block_id,category) {
  const cfg=settings(db),all=complaintRows(db).filter(c=>(!block_id||c.block_id===block_id)&&(!category||c.category===category));
  const recent=all.filter(c=>Date.now()-Date.parse(c.created_at)<=days(cfg.recurring_window_days));
  const groups=new Map();
  for(const c of recent) for(const [level,location] of [['room',c.room_id],['block',c.block_id],['hostel',c.hostel_id],['facility',`${c.block_id}:${c.category}`]]) {
    const key=`${level}:${location}:${c.category}`;
    if(!groups.has(key)) groups.set(key,{level,location,category:c.category,items:[]});
    groups.get(key).items.push(c);
  }
  return [...groups.values()].filter(g=>g.items.length>=cfg.recurring_min_count).map(g=>{
    const roomIds=[...new Set(g.items.map(c=>c.room_id))];
    const affected=db.prepare(`SELECT COUNT(DISTINCT student_id) n FROM allocations WHERE ended_at IS NULL AND room_id IN(${roomIds.map(()=>'?').join(',')})`).get(...roomIds).n;
    const current=g.items.filter(c=>Date.now()-Date.parse(c.created_at)<=days(7)).length,previous=g.items.filter(c=>{const age=Date.now()-Date.parse(c.created_at);return age>days(7)&&age<=days(14);}).length;
    const timestamps=g.items.map(c=>c.created_at).sort();
    return {level:g.level,location:g.location,category:g.category,count:g.items.length,open_count:g.items.filter(c=>c.status!=='resolved').length,distinct_reporters:new Set(g.items.map(c=>c.student_id)).size,potentially_affected_residents:affected,affected_rooms:roomIds,current_7_days:current,previous_7_days:previous,trend:current>previous?'increasing':current<previous?'decreasing':'stable',severity:bands[Math.max(...g.items.map(c=>c.severity))],first_report:timestamps[0],last_report:timestamps.at(-1),recommendation:`Arrange a ${g.category} root-cause inspection for ${g.location}; verify repairs with follow-up feedback.`,caveat:'Reported pattern; common root cause has not been established.'};
  }).sort((a,b)=>b.count-a.count||a.location.localeCompare(b.location));
}
export function feedbackTrend(db,block_id,category='food') {
  const rows=db.prepare('SELECT * FROM feedback WHERE category=?'+(block_id?' AND block_id=?':'')).all(category,...(block_id?[block_id]:[]));
  const summarize=xs=>({responses:xs.length,distinct_students:new Set(xs.map(x=>x.student_id)).size,negative:xs.filter(x=>x.rating<=2).length,negative_pct:xs.length?Math.round(xs.filter(x=>x.rating<=2).length/xs.length*1000)/10:null,average_rating:xs.length?Math.round(xs.reduce((s,x)=>s+x.rating,0)/xs.length*10)/10:null});
  const current=summarize(rows.filter(x=>Date.now()-Date.parse(x.created_at)<=days(7))),previous=summarize(rows.filter(x=>{const age=Date.now()-Date.parse(x.created_at);return age>days(7)&&age<=days(14);}));
  return {category,block_id:block_id||'all',reporting_blocks:[...new Set(rows.filter(x=>Date.now()-Date.parse(x.created_at)<=days(14)).map(x=>x.block_id))],window:'Last 7 days compared with preceding 7 days',current,previous,change_percentage_points:current.responses&&previous.responses?Math.round((current.negative/current.responses-previous.negative/previous.responses)*1000)/10:null,common_issue:current.distinct_students>=5&&current.negative_pct>=40,caveat:current.distinct_students<5?'Too few distinct respondents for a strong conclusion.':'Feedback describes respondents in the reporting blocks, not every resident or other blocks in their hostel.'};
}
export function issueAnalysis(db,ctx,{block_id,category}={}) {
  if(block_id&&!db.prepare('SELECT id FROM blocks WHERE id=?').get(block_id)) throw new AppError('NOT_FOUND','Block not found.',404);
  const ownRoom=ctx.student_id?db.prepare('SELECT a.room_id,r.block_id FROM allocations a JOIN rooms r ON r.id=a.room_id WHERE a.student_id=? AND a.ended_at IS NULL').get(ctx.student_id):null;
  if(ctx.role!=='admin') {
    if(!ownRoom&&block_id) throw new AppError('NO_ALLOCATION','No current room is recorded for this student.');
    if(block_id&&block_id!==ownRoom.block_id) throw new AppError('FORBIDDEN','You can only view incident details for your current block.',403);
    block_id=ownRoom?.block_id||'__no_current_block__';
  }
  const campusRows=complaintRows(db).filter(c=>c.status!=='resolved');
  let rows=campusRows.filter(c=>(!block_id||c.block_id===block_id)&&(!category||c.category===category));
  const totals={open:rows.length,critical:rows.filter(c=>c.severity===4).length,high:rows.filter(c=>c.severity===3).length,overdue:rows.filter(c=>c.overdue).length};
  if(ctx.role!=='admin') rows=rows.map(c=>c.student_id===ctx.student_id?c:{id:c.id,category:c.category,block_id:c.block_id,band:c.band,priority_score:c.priority_score,waiting_hours:c.waiting_hours,status:c.status,affected_count:c.affected_count,description:'Other resident’s report — personal details withheld'});
  const campusUrgent=campusRows.filter(c=>c.severity>=3),visibleUrgent=ctx.role==='admin'?campusUrgent:campusUrgent.filter(c=>c.block_id===ownRoom?.block_id);
  const campus_urgency={critical:campusRows.filter(c=>c.severity===4).length,high:campusRows.filter(c=>c.severity===3).length,highest_priority:visibleUrgent.slice(0,5).map(c=>({id:c.id,category:c.category,block_id:c.block_id,band:c.band,priority_score:c.priority_score,waiting_hours:c.waiting_hours,reported_in_authorized_room:ownRoom?c.room_id===ownRoom.room_id:null}))};
  const ownReports=ownRoom?campusRows.filter(c=>c.room_id===ownRoom.room_id&&c.severity>=3):[];
  campus_urgency.authorized_room_urgency=ownRoom?{room_id:ownRoom.room_id,critical:ownReports.filter(c=>c.severity===4).length,high:ownReports.filter(c=>c.severity===3).length,reports:ownReports.map(c=>({complaint_id:c.id,category:c.category,band:c.band,priority_score:c.priority_score}))}:null;
  const notification_summary=ctx.student_id?db.prepare('SELECT channel,status,COUNT(*) count FROM notifications WHERE student_id=? GROUP BY channel,status').all(ctx.student_id):null;
  return {scope:{block_id:block_id||'all',category:category||'all',authorized_student_id:ctx.student_id||null,authorized_room:ownRoom||null},campus_urgency,notification_summary,notification_limit:'Only in-app records and unsent external drafts exist; no SMS/email is sent.',totals,complaints:rows.slice(0,30),patterns:patterns(db,block_id,category),feedback:feedbackTrend(db,block_id,category||'food'),rules:{severity_first:true,within_band_weights:settings(db).priority_weights,recurring_window_days:settings(db).recurring_window_days},as_of:now(),source:'Complaint records, feedback and configured deterministic aggregation'};
}
export function roomOptions(db,ctx,{student_id,preferred_block}={},reserved={}) {
  const sid=studentId(db,ctx,student_id),s=db.prepare('SELECT * FROM students WHERE id=?').get(sid),cfg=settings(db);
  const allocation=db.prepare('SELECT room_id FROM allocations WHERE student_id=? AND ended_at IS NULL').get(sid);
  const considered=roomRows(db).map(r=>{
    const reasons=[];
    if(r.id===allocation?.room_id) reasons.push('Already allocated to this room');
    if(!r.usable) reasons.push('Room or block is unavailable');
    if(r.available-(reserved[r.id]||0)<=0) reasons.push('No unreserved vacant bed');
    if(r.eligibility!=='any'&&r.eligibility!==s.eligibility) reasons.push('Hostel eligibility restriction');
    if(s.accessible&&!r.accessible) reasons.push('Accessible room required');
    if(r.fee>s.budget) reasons.push('Semester room fee exceeds recorded budget');
    const matched={hostel:preferred_block?r.block_id===preferred_block:r.hostel_id===s.preferred_hostel,type:r.type===s.preferred_type,floor:r.floor===s.preferred_floor,quiet:!s.quiet||!!r.quiet,affordability:r.fee<=s.budget};
    const breakdown=Object.fromEntries(Object.entries(matched).map(([k,v])=>[k,v?cfg.room_weights[k]:0]));
    return {...r,eligible:reasons.length===0,rejected_reasons:reasons,score:Object.values(breakdown).reduce((a,b)=>a+b,0),score_breakdown:breakdown,matched_preferences:Object.keys(matched).filter(k=>matched[k])};
  });
  const eligible=considered.filter(r=>r.eligible).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
  return {student_id:sid,current_room:allocation?.room_id||null,campus_usable_vacant_beds:considered.reduce((sum,r)=>sum+r.available,0),constraints:{eligibility:s.eligibility,accessible:!!s.accessible,budget:s.budget,currency:'INR',budget_unit:'paise'},candidate_count:eligible.length,available_eligible_beds:eligible.reduce((sum,r)=>sum+r.available-(reserved[r.id]||0),0),recommended:eligible[0]||null,candidates:eligible,considered,rejected_count:considered.length-eligible.length,method:'Hard constraints first; weighted preferences; room ID breaks ties. A recommendation does not reserve a bed.',as_of:now()};
}
export function planRelocation(db,ctx,block_id) {
  requireAdmin(ctx);
  if(!db.prepare('SELECT id FROM blocks WHERE id=?').get(block_id)) throw new AppError('NOT_FOUND','Block not found.',404);
  const residents=db.prepare(`SELECT s.*,a.room_id,a.created_at allocated_at FROM students s JOIN allocations a ON a.student_id=s.id AND a.ended_at IS NULL JOIN rooms r ON r.id=a.room_id WHERE r.block_id=? ORDER BY s.id`).all(block_id);
  const excluded=roomRows(db).filter(r=>r.block_id===block_id);
  const reserved=Object.fromEntries(excluded.map(r=>[r.id,r.capacity]));
  const ranked=residents.map(s=>({...s,options:roomOptions(db,ctx,{student_id:s.id},reserved).available_eligible_beds})).sort((a,b)=>b.accessible-a.accessible||a.options-b.options||a.arrival_at.localeCompare(b.arrival_at)||a.id.localeCompare(b.id));
  const moves=[],unplaced=[];
  for(const s of ranked) {
    const result=roomOptions(db,ctx,{student_id:s.id},reserved),r=result.recommended;
    if(!r) {unplaced.push({student_id:s.id,name:s.name,from_room:s.room_id,reason:'No remaining eligible usable vacancy; administrator-arranged temporary accommodation needed.'});continue;}
    reserved[r.id]=(reserved[r.id]||0)+1;
    moves.push({student_id:s.id,name:s.name,from_room:s.room_id,to_room:r.id,to_block:r.block_id,score:r.score,score_breakdown:r.score_breakdown,accessible:!!s.accessible});
  }
  return {block_id,affected_students:residents.length,moves,unplaced,relocatable:moves.length,shortage:unplaced.length,algorithm:'Constrained-first deterministic greedy matching; accessibility needs, fewest eligible beds, arrival order, then student ID. Not a guaranteed global optimum.',fee_note:'Room changes may affect semester charges. This plan does not change the ledger; accounts must review any adjustments.',requires_approval:true,as_of:now()};
}
export function searchPolicies(db,query) {
  if(typeof query!=='string'||query.trim().length<2||query.length>500) throw new AppError('INVALID_QUERY','Enter a policy question between 2 and 500 characters.');
  const stop=new Set(['the','and','for','are','what','how','does','this','that','with','my','can','you','child','please','tell','about','want','would','when','where','who','any','need','your','there','have','from']);
  let words=(query.toLowerCase().match(/[a-z]+/g)||[]).filter(w=>w.length>2&&!stop.has(w));
  const aliases={home:'leave',weekend:'leave',curfew:'timings',timing:'timings',visiting:'visitors',payment:'fees',cost:'fees',refund:'fees',switch:'changes',transfer:'changes',danger:'safety',emergency:'safety',food:'mess'};
  words=[...new Set([...words,...words.map(w=>aliases[w]).filter(Boolean)])].slice(0,18);
  if(!words.length) return {matches:[],message:'No sufficiently specific policy terms were provided.',source:'Local demonstration handbook'};
  const expression=words.map(w=>`"${w}"`).join(' OR ');
  const rows=db.prepare(`SELECT c.*,bm25(policy_fts,3,1) rank FROM policy_fts JOIN policy_chunks c ON c.id=policy_fts.rowid WHERE policy_fts MATCH ? ORDER BY rank LIMIT 4`).all(expression);
  return {matches:rows.map(r=>({id:r.id,document:r.document,version:r.version,section:r.section,excerpt:r.content,source:r.source,citation:`[Policy ${r.id}]`})),method:'SQLite FTS5 lexical retrieval over actual indexed document sections; no embeddings',sample_policy:true,message:rows.length?'Use only relevant retrieved policy statements; cite section and version.':'No relevant policy found. Ask for an official document; do not invent a rule.'};
}
export function submitComplaint(db,ctx,input) {
  const sid=studentId(db,ctx,input.student_id),s=studentContext(db,ctx,sid);
  if(!s.room) throw new AppError('NO_ALLOCATION','A current room allocation is required to locate this complaint.');
  const text=String(input.description||'').trim();
  if(text.length<10||text.length>2000) throw new AppError('INVALID_INPUT','Describe the issue in 10–2,000 characters.');
  const valid=['water','wifi','electricity','laundry','food','maintenance','safety','security'];
  let category=input.category||'maintenance';
  if(!valid.includes(category)) throw new AppError('INVALID_INPUT','Choose a supported complaint category.');
  const emergency=/\b(fire|smoke|exposed wire|live wire|electric shock|assault|violence|unconscious|gas leak|vomiting|serious illness|food poisoning|contaminated food|contaminated water|unsafe food|unsafe water|severe bleeding)\b/i.test(text);
  if(emergency) category='safety';
  const severity=category==='safety'?4:essential.includes(category)?3:2;
  const count=Math.max(1,Math.min(s.room.occupied,Number.isInteger(input.affected_count)?input.affected_count:1));
  return transaction(db,()=>{
    const id=Number(db.prepare('INSERT INTO complaints(student_id,room_id,category,description,severity,affected_count,status,created_at) VALUES(?,?,?,?,?,?,?,?)').run(sid,s.room.id,category,text,severity,count,'open',now()).lastInsertRowid);
    event(db,'complaint_created',ctx.id,`${category} complaint #${id} recorded in ${s.room.id}.`,{complaint_id:id,student_id:sid});
    if(severity===4) for(const a of db.prepare('SELECT student_id FROM allocations WHERE room_id=? AND ended_at IS NULL').all(s.room.id)) notice(db,a.student_id,'Critical room concern reported',`A critical concern has been reported in room ${s.room.id}. Staff assessment is required. Contact the warden or emergency support for immediate danger.`,`complaint:${id}`);
    return {id,status:'open',category,severity:bands[severity],message:severity===4?'Critical concern flagged immediately. Contact the warden or emergency support now.':'Complaint saved for review.',classification:'Selected category with deterministic safety keyword/severity floor; ambiguous issues require staff review.'};
  });
}
function notice(db,sid,title,body,key) {
  for(const channel of ['in_app','external_draft']) db.prepare('INSERT OR IGNORE INTO notifications(student_id,title,body,channel,status,dedupe_key,created_at) VALUES(?,?,?,?,?,?,?)').run(sid,title,body,channel,channel==='in_app'?'created':'draft',`${key}:${sid}:${channel}`,now());
}
export function proposeAction(db,ctx,input) {
  const kind=input.kind,reason=String(input.reason||'').trim();
  if(reason.length<8||reason.length>1500) throw new AppError('INVALID_INPUT','Provide a reason between 8 and 1,500 characters.');
  let sid=null,payload;
  if(kind==='transfer') {
    sid=studentId(db,ctx,input.student_id);
    const options=roomOptions(db,ctx,{student_id:sid});
    const target=options.candidates.find(r=>r.id===input.room_id);
    if(!target) throw new AppError('NO_SUITABLE_ROOM','This room is no longer eligible or available. Refresh the alternatives.');
    payload={moves:[{student_id:sid,from_room:options.current_room,to_room:target.id,score:target.score}],summary:`Move ${sid} from ${options.current_room||'unallocated'} to ${target.id}.`,fee_note:'Any fee adjustment requires a separate accounts review.'};
  } else if(kind==='relocation') {
    requireAdmin(ctx);if(input.room_id||input.student_id||input.complaint_id)throw new AppError('INVALID_ARGUMENTS','For one student use transfer with a destination room_id. Bulk relocation accepts only the unavailable source block_id and reason.');
    const source=db.prepare('SELECT status FROM blocks WHERE id=?').get(input.block_id||'');if(!source)throw new AppError('NOT_FOUND','Source block not found.',404);if(source.status!=='unavailable')throw new AppError('NOT_APPLICABLE','Bulk evacuation requires an unavailable source block. Use individual transfers for other room changes.');
    payload=planRelocation(db,ctx,input.block_id);payload.source_block_status=source.status;
    if(!payload.moves.length) throw new AppError('NO_SUITABLE_ROOM','No eligible transfers can be proposed. Arrange temporary accommodation manually.');
  } else if(['maintenance','escalation'].includes(kind)) {
    const c=db.prepare(`SELECT c.*,r.block_id FROM complaints c JOIN rooms r ON r.id=c.room_id WHERE c.id=?`).get(input.complaint_id||-1);
    if(!c) throw new AppError('NOT_FOUND','Select an existing complaint for this action.',404);
    sid=studentId(db,ctx,c.student_id);payload={complaint_id:c.id,block_id:c.block_id,student_id:sid,summary:`${kind==='maintenance'?'Request maintenance for':'Escalate'} complaint #${c.id} in block ${c.block_id}.`};
  } else if(kind==='leave') {
    sid=studentId(db,ctx,input.student_id);
    const {departure,return_date}=input;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(departure||'')||!/^\d{4}-\d{2}-\d{2}$/.test(return_date||'')||!Number.isFinite(Date.parse(departure))||!Number.isFinite(Date.parse(return_date))||new Date(departure).toISOString().slice(0,10)!==departure||new Date(return_date).toISOString().slice(0,10)!==return_date||departure<now().slice(0,10)||return_date<departure||Date.parse(return_date)-Date.parse(departure)>days(30)) throw new AppError('INVALID_DATES','Use valid future departure/return dates, with a return within 30 days.');
    const parentAcknowledged=ctx.role==='parent';
    payload={student_id:sid,departure,return_date,requires_guardian_ack:!parentAcknowledged,guardian_ack_recorded_by_parent:parentAcknowledged,short_notice:Date.parse(departure)-Date.now()<days(1),summary:`Leave for ${sid}: ${departure} to ${return_date}. ${parentAcknowledged?'Parent acknowledgement recorded; warden approval required.':'Warden approval and guardian acknowledgement required.'}`};
  } else throw new AppError('INVALID_ACTION','Unsupported action type.');
  return transaction(db,()=>{
    if(kind==='leave') payload.leave_request_id=Number(db.prepare('INSERT INTO leave_requests(student_id,departure,return_date,reason,status,guardian_ack,created_at) VALUES(?,?,?,?,?,?,?)').run(sid,payload.departure,payload.return_date,reason,'pending',payload.guardian_ack_recorded_by_parent?1:0,now()).lastInsertRowid);
    payload.expires_at=new Date(Date.now()+30*60000).toISOString();
    const id=Number(db.prepare('INSERT INTO proposals(kind,student_id,created_by,reason,payload,status,created_at) VALUES(?,?,?,?,?,?,?)').run(kind,sid,ctx.id,reason,JSON.stringify(payload),'pending',now()).lastInsertRowid);
    event(db,'proposal_created',ctx.id,`${kind} proposal #${id} awaits administrator approval.`,{proposal_id:id,student_id:sid});
    return {id,kind,status:'pending',reason,payload,message:'Prepared only. No room allocation or external notification has occurred.'};
  });
}
export function proposalsFor(db,ctx) {
  return db.prepare('SELECT * FROM proposals'+(ctx.role==='admin'?'':' WHERE student_id=?')+' ORDER BY id DESC LIMIT 40').all(...(ctx.role==='admin'?[]:[ctx.student_id])).map(p=>({...p,payload:JSON.parse(p.payload),result:p.result?JSON.parse(p.result):null}));
}
export function executeProposal(db,ctx,id,{approve=true,guardian_ack=false}={}) {
  requireAdmin(ctx);
  return transaction(db,()=>{
    const p=db.prepare('SELECT * FROM proposals WHERE id=?').get(id);
    if(!p) throw new AppError('NOT_FOUND','Proposal not found.',404);
    if(p.status==='executed') return {...JSON.parse(p.result),already_executed:true};
    if(p.status!=='pending') throw new AppError('CONFLICT','This proposal is no longer pending.',409);
    const payload=JSON.parse(p.payload);
    if(!approve) {
      db.prepare("UPDATE proposals SET status='rejected' WHERE id=?").run(id);
      if(payload.leave_request_id) db.prepare("UPDATE leave_requests SET status='rejected' WHERE id=?").run(payload.leave_request_id);
      event(db,'proposal_rejected',ctx.id,`Proposal #${id} rejected.`,{proposal_id:id});
      return {id,status:'rejected'};
    }
    if(Date.parse(payload.expires_at)<Date.now()) throw new AppError('EXPIRED','This proposal expired. Generate a fresh proposal from current data.',409);
    const result={id,kind:p.kind,status:'executed',moved:0,notifications:'In-app records created; external messages remain unsent drafts.'};
    if(['transfer','relocation'].includes(p.kind)) {
      if(p.kind==='relocation'&&db.prepare('SELECT status FROM blocks WHERE id=?').get(payload.block_id)?.status!==payload.source_block_status) throw new AppError('CONFLICT','The source block condition changed. Generate a fresh plan before moving residents.',409);
      for(const move of payload.moves) {
        const active=db.prepare('SELECT * FROM allocations WHERE student_id=? AND ended_at IS NULL').get(move.student_id);
        if((active?.room_id||null)!==move.from_room) throw new AppError('CONFLICT',`${move.student_id} has a different allocation. Generate a new plan.`,409);
        const options=roomOptions(db,ctx,{student_id:move.student_id});
        if(!options.candidates.some(r=>r.id===move.to_room)) throw new AppError('CONFLICT',`Room ${move.to_room} is no longer eligible or vacant. Generate a new plan.`,409);
        if(active) db.prepare('UPDATE allocations SET ended_at=? WHERE id=?').run(now(),active.id);
        db.prepare('INSERT INTO allocations(student_id,room_id,created_at) VALUES(?,?,?)').run(move.student_id,move.to_room,now());
        notice(db,move.student_id,'Room transfer approved',`Your allocation changed from ${move.from_room||'unallocated'} to ${move.to_room}. Contact the assigned warden for move-in support. Any fee adjustment needs accounts review.`,`proposal:${id}`);
        result.moved++;
      }
      result.remaining_shortage=p.kind==='relocation'?planRelocation(db,ctx,payload.block_id).shortage:0;
    } else if(['maintenance','escalation'].includes(p.kind)) {
      const c=db.prepare('SELECT * FROM complaints WHERE id=?').get(payload.complaint_id);
      if(!c||c.status==='resolved') throw new AppError('CONFLICT','The complaint is already resolved or no longer available.',409);
      db.prepare("UPDATE complaints SET status='acknowledged' WHERE id=?").run(c.id);
      if(p.kind==='maintenance') result.maintenance_id=Number(db.prepare('INSERT INTO maintenance(complaint_id,block_id,description,created_at) VALUES(?,?,?,?)').run(c.id,payload.block_id,p.reason,now()).lastInsertRowid);
      notice(db,c.student_id,p.kind==='maintenance'?'Maintenance requested':'Complaint escalated',`Complaint #${c.id} has been ${p.kind==='maintenance'?'referred for maintenance':'escalated to the warden'}. This does not mean the issue has been repaired.`,`proposal:${id}`);
    } else if(p.kind==='leave') {
      if(payload.requires_guardian_ack&&!guardian_ack) throw new AppError('ACK_REQUIRED','Record guardian acknowledgement before approving leave.');
      const overlap=db.prepare("SELECT id FROM leave_requests WHERE student_id=? AND status='approved' AND departure<=? AND return_date>=?").get(p.student_id,payload.return_date,payload.departure);
      if(overlap) throw new AppError('CONFLICT','This overlaps an approved leave request.',409);
      db.prepare("UPDATE leave_requests SET status='approved',guardian_ack=1 WHERE id=?").run(payload.leave_request_id);
      notice(db,p.student_id,'Leave approved',`Leave approved from ${payload.departure} to ${payload.return_date}; ${payload.guardian_ack_recorded_by_parent?'parent acknowledgement was recorded with the request':'guardian acknowledgement was recorded by the administrator'}.`,`proposal:${id}`);
      result.leave_request_id=payload.leave_request_id;
    }
    db.prepare("UPDATE proposals SET status='executed',executed_at=?,result=? WHERE id=?").run(now(),JSON.stringify(result),id);
    event(db,'proposal_executed',ctx.id,`Proposal #${id} executed${result.moved?`: ${result.moved} students transferred`:''}.`,{proposal_id:id,student_id:p.student_id,...result});
    return result;
  });
}
export function simulate(db,ctx,type,block_id='B') {
  requireAdmin(ctx);
  if(!db.prepare('SELECT id FROM blocks WHERE id=?').get(block_id)) throw new AppError('NOT_FOUND','Block not found.',404);
  const allowed=['block_closure','water_outage','cctv_failure','complaint_surge','arrival_surge','capacity_reduction','recover'];
  if(!allowed.includes(type)) throw new AppError('INVALID_SCENARIO','Unknown simulation event.');
  return transaction(db,()=>{
    if(type==='recover') {
      db.prepare("UPDATE blocks SET status='available'").run();
      db.prepare("UPDATE rooms SET capacity=4,status='available'").run();
      db.prepare("UPDATE observations SET status='operational',observed_at=?,note='Service recovery recorded in simulation.'").run(now());
      db.prepare("UPDATE complaints SET status='resolved',resolved_at=? WHERE source='simulation'").run(now());
      db.prepare("UPDATE config SET value='false' WHERE key='scenario_active'").run();
      const eid=event(db,'simulation_recovery',ctx.id,'Simulated outages recovered. Completed transfers were retained.',{type,block_id});
      return {event_id:eid,type,message:'Services and blocks restored. Existing transfers and audit history retained.'};
    }
    const affected=db.prepare(`SELECT a.student_id,a.room_id FROM allocations a JOIN rooms r ON r.id=a.room_id WHERE a.ended_at IS NULL AND r.block_id=? ORDER BY a.student_id`).all(block_id);
    if(type==='block_closure') {
      if(db.prepare('SELECT status FROM blocks WHERE id=?').get(block_id).status==='unavailable') throw new AppError('ALREADY_APPLIED','This block is already unavailable.');
      db.prepare("UPDATE blocks SET status='unavailable' WHERE id=?").run(block_id);
      db.prepare("UPDATE observations SET status='unavailable',observed_at=?,note='Simulated supply outage; administrator explicitly closed block.' WHERE block_id=? AND kind='water'").run(now(),block_id);
    } else if(type==='water_outage'||type==='cctv_failure') {
      const kind=type==='water_outage'?'water':'cctv';
      db.prepare("UPDATE observations SET status='unavailable',observed_at=?,note='Simulated outage recorded. No automatic block closure.' WHERE block_id=? AND kind=?").run(now(),block_id,kind);
    } else if(type==='capacity_reduction') {
      const room=roomRows(db).find(r=>r.block_id===block_id&&r.occupied>=4);
      if(!room) throw new AppError('NOT_APPLICABLE','No fully occupied four-bed room is available for this scenario.');
      db.prepare('UPDATE rooms SET capacity=3 WHERE id=?').run(room.id);
    } else if(type==='arrival_surge') {
      const hostel=db.prepare('SELECT hostel_id FROM blocks WHERE id=?').get(block_id).hostel_id;
      const gender=db.prepare('SELECT eligibility FROM hostels WHERE id=?').get(hostel).eligibility;
      const stamp=(db.prepare('SELECT COALESCE(MAX(id),0)+1 n FROM events').get().n).toString(36);
      for(let i=0;i<12;i++) db.prepare('INSERT INTO students VALUES(?,?,?,?,?,?,?,?,?,?)').run(`N${stamp}${i}`,`Expected resident ${i+1}`,gender==='female'?'female':'male',0,2400000,hostel,'Shared · 4 beds',0,1,new Date(Date.now()+days(2)).toISOString());
    }
    if(affected.length&&type!=='arrival_surge') {
      const selected=type==='complaint_surge'?affected.slice(0,4):affected.slice(0,1);
      for(const s of selected) db.prepare('INSERT INTO complaints(student_id,room_id,category,description,severity,affected_count,status,created_at,source) VALUES(?,?,?,?,?,?,?,?,?)').run(s.student_id,s.room_id,type==='cctv_failure'?'security':type==='complaint_surge'?'wifi':type==='capacity_reduction'?'maintenance':'water',`Simulation: ${type.replaceAll('_',' ')} in block ${block_id}. Staff review required.`,type==='block_closure'?4:3,Math.max(1,affected.length),'open',now(),'simulation');
    }
    db.prepare("UPDATE config SET value='true' WHERE key='scenario_active'").run();
    const eid=event(db,'simulation_event',ctx.id,`${type.replaceAll('_',' ')} recorded in block ${block_id}.`,{type,block_id,affected_students:affected.length});
    if(['block_closure','cctv_failure'].includes(type)) for(const s of affected) notice(db,s.student_id,'Hostel condition requires attention',`A simulated ${type.replaceAll('_',' ')} affects block ${block_id}. Contact the responsible warden. ${type==='block_closure'?'Your allocation remains recorded until an approved transfer.':''}`,`event:${eid}`);
    return {event_id:eid,type,block_id,affected_students:affected.length,message:'Simulation wrote real application records. Monitoring now evaluates the new state.'};
  });
}
export function monitor(db) {
  const cap=capacity(db),issues=complaintRows(db).filter(c=>c.status!=='resolved'),next=[];
  for(const b of cap.blocks) {
    if(b.displaced) next.push({key:`closed:${b.id}`,severity:'critical',title:`${b.name}: ${b.displaced} residents need alternative rooms`,block_id:b.id,details:{displaced:b.displaced,action:'Prepare a constraint-aware relocation plan.'}});
    if(b.overcrowded_rooms.length) next.push({key:`overcrowded:${b.id}`,severity:'critical',title:`${b.name}: room capacity exceeded`,block_id:b.id,details:{rooms:b.overcrowded_rooms,action:'Relocate excess occupants to eligible beds.'}});
    if(['high','critical'].includes(b.pressure)) next.push({key:`pressure:${b.id}`,severity:b.pressure==='critical'?'high':'medium',title:`${b.name}: ${b.occupancy_pct}% allocated`,block_id:b.id,details:{occupancy:b.occupancy_pct,action:'Review confirmed arrivals and eligible reserve capacity.'}});
    const safety=safetyFor(db,b.id);
    if(safety.level!=='no_recorded_issue') next.push({key:`safety:${b.id}`,severity:safety.level==='critical'?'critical':safety.level==='degraded'?'high':'medium',title:`${b.name}: safety observations ${safety.level}`,block_id:b.id,details:{issues:safety.issues,action:'Ask the warden to verify current conditions and escalate hazards.'}});
  }
  for(const o of observations(db)) if(!['cctv','guards','entry_checks'].includes(o.kind)&&o.effective_status!=='operational') next.push({key:`facility:${o.id}`,severity:essential.includes(o.kind)&&o.status==='unavailable'?'high':'medium',title:`Block ${o.block_id}: ${o.kind.replaceAll('_',' ')} ${o.effective_status}`,block_id:o.block_id,details:{kind:o.kind,status:o.effective_status,action:o.stale?'Request a fresh observation.':'Arrange maintenance and assess affected residents.'}});
  for(const c of issues.filter(c=>c.severity===4)) next.push({key:`critical:${c.id}`,severity:'critical',title:`Critical ${c.category} complaint #${c.id}`,block_id:c.block_id,details:{complaint_id:c.id,action:'Immediate warden review and emergency response if necessary.'}});
  for(const p of patterns(db).filter(p=>p.level==='block'&&p.open_count>0)) next.push({key:`recurrence:${p.location}:${p.category}`,severity:p.severity,title:`Block ${p.location}: ${p.count} related ${p.category} reports`,block_id:p.location,details:{count:p.count,affected:p.potentially_affected_residents,action:p.recommendation}});
  if(cap.totals.projected_shortage) next.push({key:'campus_shortage',severity:'critical',title:`${cap.totals.projected_shortage} beds short against usable capacity and confirmed arrivals`,block_id:null,details:{shortage:cap.totals.projected_shortage,action:'Check eligibility-specific relocation options and arrange remaining accommodation.'}});
  if(cap.totals.eligibility_shortage) next.push({key:'eligible_shortage',severity:cap.totals.displaced?'critical':'high',title:`${cap.totals.eligibility_shortage} residents lack an eligible bed under current constraints`,block_id:null,details:{shortage:cap.totals.eligibility_shortage,method:cap.totals.demand_matching_method,action:'Review the constraint-aware plan and arrange approved temporary accommodation for unmatched demand.'}});
  const active=new Set(next.map(x=>x.key));
  transaction(db,()=>{
    for(const f of next) {
      const old=db.prepare('SELECT * FROM findings WHERE key=?').get(f.key),details=JSON.stringify(f.details);
      if(!old) {
        db.prepare('INSERT INTO findings VALUES(?,?,?,?,?,?,?,?)').run(f.key,f.severity,f.title,f.block_id,details,1,now(),now());
        event(db,'finding_detected','monitor',f.title,{finding_key:f.key,block_id:f.block_id});
      } else if(!old.active||old.details!==details||old.severity!==f.severity||old.title!==f.title) {
        db.prepare('UPDATE findings SET severity=?,title=?,details=?,active=1,last_changed=? WHERE key=?').run(f.severity,f.title,details,now(),f.key);
        event(db,'finding_updated','monitor',f.title,{finding_key:f.key,block_id:f.block_id});
      }
    }
    for(const f of db.prepare('SELECT key,title FROM findings WHERE active=1').all()) if(!active.has(f.key)) {
      db.prepare('UPDATE findings SET active=0,last_changed=? WHERE key=?').run(now(),f.key);
      event(db,'finding_cleared','monitor',`Cleared: ${f.title}`,{finding_key:f.key});
    }
  });
  return {evaluated_at:now(),active_findings:next.length};
}
export function dashboard(db,ctx) {
  const cap=capacity(db),issues=issueAnalysis(db,ctx),own=ctx.student_id?studentContext(db,ctx):null;
  const service_complaints=complaintRows(db).filter(c=>ctx.role==='admin'||c.block_id===own?.room?.block_id).map(c=>({id:c.id,room_id:c.room_id,block_id:c.block_id,category:c.category,description:ctx.role==='admin'||c.student_id===ctx.student_id?c.description:'Details hidden to protect another resident’s privacy.',severity:c.severity,status:c.status,created_at:c.created_at,affected_count:c.affected_count,reported_by_linked_student:c.student_id===ctx.student_id}));
  if(ctx.role!=='admin') {
    const ownBlock=own?.room?.block_id;
    cap.blocks=cap.blocks.filter(b=>b.id===ownBlock);
    cap.blocks=cap.blocks.map(b=>({...b,wardens:b.wardens.filter(w=>w.block_id===ownBlock)}));
  }
  const allFindings=db.prepare("SELECT * FROM findings WHERE active=1 ORDER BY CASE severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,last_changed DESC").all().map(f=>({...f,details:JSON.parse(f.details)}));
  const notifications=db.prepare('SELECT * FROM notifications'+(ctx.role==='admin'?'':' WHERE student_id=?')+' ORDER BY id DESC LIMIT 40').all(...(ctx.role==='admin'?[]:[ctx.student_id]));
  const events=ctx.role==='admin'?db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT 30').all().map(e=>({...e,data:JSON.parse(e.data)})):db.prepare('SELECT id,title summary,created_at,channel kind FROM notifications WHERE student_id=? ORDER BY id DESC LIMIT 20').all(ctx.student_id);
  return {persona:ctx,capacity:cap,issues,service_complaints,facilities:observations(db,ctx.role==='admin'?undefined:own?.room?.block_id).filter(o=>!['cctv','guards','entry_checks'].includes(o.kind)),safety:cap.blocks.map(b=>({block_id:b.id,block_name:b.name,...safetyFor(db,b.id)})),findings:ctx.role==='admin'?allFindings:allFindings.filter(f=>!f.block_id||f.block_id===own?.room?.block_id),student:own,payments:own?paymentSummary(db,ctx):null,proposals:proposalsFor(db,ctx),notifications,events,settings:settings(db),policies:db.prepare('SELECT id,document,version,section,source FROM policy_chunks').all(),as_of:now()};
}
