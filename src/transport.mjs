import https from 'node:https';
import dns from 'node:dns';

// Reuse TLS connections and briefly cache successful OS DNS lookups.
// The hostname, system resolver and certificate verification remain unchanged.
let cached=null;
function lookup(hostname,options,callback){
  if(hostname!=='api.groq.com')return callback(Error('Unsupported provider host'));
  const finish=addresses=>options?.all?callback(null,addresses):callback(null,addresses[0].address,addresses[0].family);
  if(cached&&cached.expires>Date.now())return queueMicrotask(()=>finish(cached.addresses));
  dns.lookup(hostname,{family:4,all:true},(error,addresses)=>{
    if(error)return callback(error);
    if(!addresses.length)return callback(Error('No provider address'));
    cached={addresses,expires:Date.now()+60000};finish(addresses);
  });
}
const agent=new https.Agent({keepAlive:true,maxSockets:3,maxFreeSockets:2,timeout:65000,lookup});

export async function groqFetch(url,options={}){
  if(url!=='https://api.groq.com/openai/v1/chat/completions')throw Error('Unsupported provider endpoint');
  return new Promise((resolve,reject)=>{
    const request=https.request(url,{method:options.method,headers:options.headers,signal:options.signal,agent,family:4},response=>{
      const chunks=[];let size=0;
      response.on('data',chunk=>{size+=chunk.length;if(size>2_000_000){request.destroy(Error('Provider response too large'));return;}chunks.push(chunk);});
      response.on('error',reject);
      response.on('end',()=>{const body=Buffer.concat(chunks).toString('utf8');resolve({ok:response.statusCode>=200&&response.statusCode<300,status:response.statusCode,headers:{get:name=>response.headers[name.toLowerCase()]??null},json:async()=>JSON.parse(body)});});
    });
    request.on('error',reject);request.end(options.body);
  });
}
