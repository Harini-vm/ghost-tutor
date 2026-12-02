import { chunkPage } from './src/core/ingest/index.ts';
const t = Array.from({length:3000},(_, i)=>'w'+i).join(' ')+' '+'x'.repeat(2000)+'  tail';
const cs = chunkPage(t,1,'a');
let ok = cs.every(c=>t.slice(c.startOffset,c.startOffset+c.text.length)===c.text && c.text.length<=800);
const cov = new Array(t.length).fill(false);
cs.forEach(c=>{for(let i=0;i<c.text.length;i++)cov[c.startOffset+i]=true});
for(let i=0;i<t.length;i++) if(!/\s/.test(t[i])&&!cov[i]) ok=false;
require('fs').writeFileSync('tmp-out.txt', cs.length+' '+ok);
