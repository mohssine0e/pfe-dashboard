import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const root=new URL('../',import.meta.url);
const read=file=>fs.readFile(new URL(file,root),'utf8');

test('all first-party styles and ES modules share a single explicit release version',async()=>{
  const html=await read('index.html');
  const entries=[...html.matchAll(/(?:src|href)="(\.\/[^"?#]+\.(?:js|css)[^"]*)"/g)].map(m=>m[1]);
  assert.equal(entries.length,4,'expected one stylesheet and three entry scripts');
  const versions=new Set(),visited=new Set();
  const walk=async spec=>{
    const url=new URL(spec,root);const version=url.searchParams.get('v');
    assert.match(version||'',/^[0-9A-Za-z-]+$/, 'missing release version '+spec);
    versions.add(version);
    const path=url.pathname.slice(root.pathname.length);assert.ok(path&&!path.includes('..'));
    if(visited.has(path))return;
    visited.add(path);
    const source=await read(path);
    if(path.endsWith('.js')){
      for(const match of source.matchAll(/(?:from\s*|import\s*\()(['"])(\.\/[^'"]+)\1/g)){
        await walk(match[2]);
      }
    }
  };
  for(const entry of entries)await walk(entry);
  assert.equal(versions.size,1,'mixed first-party cache versions');
  assert.deepEqual([...visited].sort(),['app.js','dashboard.css','private.js','tracker-core.js','work-queue.js','workspace.js']);
});
