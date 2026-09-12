import fs from 'node:fs';
import path from 'node:path';
import {ROOT,configuration} from '../src/config.mjs';
import {createDatabase} from '../src/db.mjs';

if(!process.argv.includes('--confirm')){
  console.log('Stop Haven first. To back up the local demonstration database and reset fictional records, run: node scripts/reset-demo.mjs --confirm');
  process.exit(1);
}
let running=false;
try{const r=await fetch(`http://127.0.0.1:${configuration().port}/api/health`,{signal:AbortSignal.timeout(1500)});running=r.ok;}catch{}
if(running){console.error('Haven is running. Stop it before resetting the demo. No files were changed.');process.exit(1);}
const dataRoot=path.resolve(ROOT,'data'),file=path.join(dataRoot,'haven.sqlite');
if(!file.startsWith(dataRoot+path.sep))throw Error('Invalid database path');
if(fs.existsSync(file)){
  const backup=path.join(dataRoot,'backups',new Date().toISOString().replace(/[:.]/g,'-'));
  fs.mkdirSync(backup,{recursive:true});
  for(const suffix of ['','-wal','-shm']){
    const source=file+suffix;
    if(!path.resolve(source).startsWith(dataRoot+path.sep))throw Error('Invalid backup source');
    if(fs.existsSync(source))fs.renameSync(source,path.join(backup,path.basename(source)));
  }
  console.log('Previous demo database preserved in data/backups.');
}
const db=createDatabase(file);db.close();
console.log('Fresh fictional records created: 95 residents, 120 beds, 25 vacancies. Start Haven to continue.');
