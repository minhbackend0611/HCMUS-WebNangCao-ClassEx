import {readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {markers} from './markers.ts';
const html=readFileSync('public/dashboard.html','utf8'),source=readFileSync('public/app.js','utf8');
const elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{innerHTML:'',textContent:'',value:'live',style:{},classList:{add(){},remove(){}},addEventListener(){}}]));
const context=vm.createContext({Date,JSON,Set,console,setTimeout(){},document:{body:{dataset:{page:'dashboard'}},getElementById:id=>elements.get(id)||null,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}},EventSource:class{}});
vm.runInContext(source+'\nglobalThis.testRender=render;globalThis.testSelect=k=>{viewKey=k;render(current,true)}',context);
let snapshots=0,held=0;
for(const file of readdirSync('evidence').filter(f=>/^manual-[a-f0-9-]+\.json$/.test(f)).sort((a,b)=>statSync('evidence/'+b).mtimeMs-statSync('evidence/'+a).mtimeMs).slice(0,18)){
 const manual=JSON.parse(readFileSync('evidence/'+file,'utf8'));
 for(const snap of manual.snapshots||[]){
  const state={...snap,manual,active:null,markerOptions:markers,logs:[]};context.testRender(state);context.testSelect('manual:'+snap.id);
  assert.ok(elements.get('snapshot').innerHTML.includes('manual:'+snap.id));
  assert.ok(elements.get('manual-processes').innerHTML.includes('data-control="kill"'));
  assert.ok(elements.get('db-stages').innerHTML.includes('<h3>jobs</h3>'));
  for(const p of Object.values(snap.processes))if(p.status==='AT_MARKER'){held++;assert.ok(elements.get('manual-processes').innerHTML.includes(p.marker));assert.ok(elements.get('manual-processes').innerHTML.includes('data-control="resume"'))}
  assert.ok(!elements.get('toast').textContent.startsWith('Không hiển thị'));
  snapshots++;
 }
}
assert.ok(snapshots>0);assert.ok(held>0,'Need real held-marker snapshots');
console.log('Manual renderer PASS:',snapshots,'real database snapshots;',held,'held-marker views');
writeFileSync('evidence/manual-render-results.json',JSON.stringify({status:'PASSED',snapshots,held_marker_views:held,browser_layout_verified:false},null,2));
