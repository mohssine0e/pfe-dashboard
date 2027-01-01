import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
test('private snapshot overview, filtered records and pagination are operational',async()=>{
 const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');const make=(tagName='DIV')=>({tagName,value:'',children:[],innerHTML:'',textContent:'',hidden:false,events:{},classList:{toggle(){}},addEventListener(k,fn){this.events[k]=fn},replaceChildren(){this.children=[]},append(...items){this.children.push(...items)},setAttribute(){}});
 const ids=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],make(/Filter|Scope|Sort|Owner|State/.test(m[1])?'SELECT':'INPUT')]));
 globalThis.document={getElementById:id=>ids.get(id)||null,createElement:make,body:{classList:{toggle(){}}},addEventListener(){},dispatchEvent(){}};globalThis.window={};
 const snapshot={version:1,generatedAt:'2027-01-01T10:00:00Z',tasks:[{id:'t1',title:'Time critical',status:'blocked',priority:'urgent',owner:'user',due:'2027-01-02'}],applications:Array.from({length:18},(_,i)=>({id:'app'+i,company:'Example '+i,role:'Backend PFE',date:'2027-01-01',status:i===2?'bounced':'applied',channel:'email',evidence:'Private evidence'}))};
 globalThis.localStorage={getItem(){return JSON.stringify(snapshot)}};globalThis.fetch=async p=>({ok:true,json:async()=>JSON.parse(await fs.readFile(new URL('../'+String(p).split('?')[0].replace('./',''),import.meta.url),'utf8'))});
 await import('../app.js');for(let i=0;i<40&&!window.__dash;i++)await new Promise(r=>setTimeout(r,10));
 assert.ok(window.__dash,ids.get('loadError').innerHTML);assert.ok(ids.get('stats').innerHTML.includes('Recent attempts'));assert.ok(ids.get('nextList').innerHTML.includes('Time critical'));assert.equal(ids.get('badgeTasks').textContent,1);
 ids.get('applicationScope').value='private';ids.get('applicationScope').events.change();assert.equal(ids.get('applicationResults').textContent,'18 matching records');assert.equal((ids.get('appliedActive').innerHTML.match(/<tr>/g)||[]).length,16);
 ids.get('applicationPagination').events.click({target:{closest(){return {dataset:{page:'next'},disabled:false}}}});assert.equal((ids.get('appliedActive').innerHTML.match(/<tr>/g)||[]).length,4);
 ids.get('searchApplications').value='Example 2';ids.get('searchApplications').events.input();ids.get('applicationFilter').value='bounced';ids.get('applicationFilter').events.change();assert.equal(ids.get('applicationResults').textContent,'1 matching records');assert.ok(ids.get('appliedActive').innerHTML.includes('Delivery failed'));
});
