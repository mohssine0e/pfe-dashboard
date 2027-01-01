import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
// Smoke-test real entrypoint against existing fixture files, with a minimal DOM.
// Browser visual layout and Firebase authentication are tested separately on deployment.
test('main entrypoint renders existing snapshot and registers filters',async()=>{
 const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
 const idMap=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{innerHTML:'',textContent:'',hidden:false,value:'',tagName:m[1].includes('Filter')?'SELECT':'INPUT',classList:{toggle(){}},addEventListener(){},replaceChildren(){},append(){}}]));
 globalThis.document={getElementById:id=>idMap.get(id)||null,body:{classList:{toggle(){}}},createElement(){return {textContent:'',append(){}}},addEventListener(){},dispatchEvent(){}};
 globalThis.window={};globalThis.localStorage={getItem(){return null}};
 globalThis.fetch=async p=>{const f=String(p).split('?')[0].replace('./','');return {ok:true,json:async()=>JSON.parse(await fs.readFile(new URL('../'+f,import.meta.url),'utf8'))}};
 const entry=html.match(/<script type="module" src="([^"]*app\.js[^"]*)"/)?.[1];assert.ok(entry,'HTML app entrypoint missing');await import(new URL('../'+entry.replace('./',''),import.meta.url));for(let i=0;i<40&&!window.__dash;i++)await new Promise(r=>setTimeout(r,10));
 assert.ok(window.__dash, idMap.get('loadError').innerHTML);assert.ok(window.__dash.applied>0);assert.ok(idMap.get('stats').innerHTML.includes('Tracked applications'));assert.ok(idMap.get('dataFreshness').textContent.includes('Historical snapshot'));assert.ok(idMap.get('appliedActive').innerHTML.includes('<table'));
});
