import {createDatabase,indexPolicies,transaction} from '../src/db.mjs';
const db=createDatabase();
try{transaction(db,()=>indexPolicies(db));console.log('Handbook passages reindexed:',db.prepare('SELECT COUNT(*) n FROM policy_chunks').get().n);}finally{db.close();}
