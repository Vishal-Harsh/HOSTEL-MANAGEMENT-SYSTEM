import fs from 'node:fs';
import path from 'node:path';
import {createDatabase} from '../src/db.mjs';
import {ROOT} from '../src/config.mjs';
const db=createDatabase(':memory:');
const tables=db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'policy_fts%' ORDER BY name").all();
let md='# SQLite data dictionary\n\nGenerated from the actual implemented schema. Monetary amounts are integer paise (INR ×100); dates use ISO 8601. Boolean flags are constrained integers. All listed operational tables are persistent in data/haven.sqlite.\n\n';
for(const table of tables){const cols=db.prepare(`PRAGMA table_info("${table.name}")`).all();const fks=db.prepare(`PRAGMA foreign_key_list("${table.name}")`).all();md+=`## ${table.name}\n\n| Column | Type | Required | Primary key | Default | Reference |\n|---|---|---|---|---|---|\n`;for(const c of cols){const fk=fks.find(x=>x.from===c.name);md+=`| ${c.name} | ${c.type} | ${c.notnull||c.pk?'Yes':'No'} | ${c.pk?'Yes':''} | ${c.dflt_value??''} | ${fk?fk.table+'.'+fk.to:''} |\n`;}md+=`\n\`\`\`sql\n${table.sql};\n\`\`\`\n\n`;}
md+='## Cross-table constraints and indexes\n\n```sql\n'+db.prepare("SELECT sql FROM sqlite_schema WHERE type IN('index','trigger') AND sql IS NOT NULL").all().map(r=>r.sql+';').join('\n')+'\n```\n\n## Document retrieval\n\npolicy_fts is a SQLite FTS5 virtual table over policy_chunks.section and policy_chunks.content. The index is rebuilt from policies/handbook.md. It stores lexical search terms, not embeddings.\n';
fs.writeFileSync(path.join(ROOT,'SCHEMA.md'),md);db.close();console.log('SCHEMA.md generated from actual table and constraint metadata.');
