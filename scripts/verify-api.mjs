import {configuration} from '../src/config.mjs';
import {providerCall} from '../src/agent.mjs';
const cfg=configuration();
try {
  const schema=[{type:'function',function:{name:'read_clock',description:'Read the application clock.',parameters:{type:'object',properties:{},required:[],additionalProperties:false}}}];
  const messages=[{role:'system',content:'Use the read_clock tool to answer time requests. Never invent its result.'},{role:'user',content:'What is the application clock time? Call the tool.'}];
  const first=await providerCall(messages,schema);
  const call=first.message.tool_calls?.find(x=>x.function.name==='read_clock');
  if(!call)throw Error('The model did not select the required tool.');
  const clock={utc:new Date().toISOString()};
  messages.push({role:'assistant',content:null,tool_calls:first.message.tool_calls},{role:'tool',tool_call_id:call.id,name:'read_clock',content:JSON.stringify(clock)});
  const second=await providerCall(messages,schema);
  console.log(JSON.stringify({ok:true,model:cfg.model,real_tool_selected:call.function.name,real_tool_result:clock,answer:second.message.content},null,2));
}catch(e){console.log(JSON.stringify({ok:false,code:e.code||'CHECK_FAILED',message:e.message},null,2));process.exitCode=1;}
