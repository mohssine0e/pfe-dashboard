/* Private, local-only work queue and application snapshot. No network I/O. */
import {TRACKER_VERSION, STATUS} from './tracker-core.js';
const KEY='pfe-dashboard.private-work.v1';
const TASK_STATUS=['todo','in progress','waiting','blocked','done','cancelled'];
const OWNERS=['assistant','user','other'];
const MAX_FILE=2_000_000;
const clean=(v,max=500)=>String(v??'').trim().slice(0,max);
const date=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v))?String(v):'';
const safeLink=v=>{try{const u=new URL(v);return u.protocol==='https:'?u.href:''}catch{return ''}};
function unique(rows){const ids=new Set();return rows.filter(x=>x.id&&!ids.has(x.id)&&ids.add(x.id));}
export function validateSnapshot(raw){
  if(!raw||typeof raw!=='object'||raw.version!==TRACKER_VERSION||!Array.isArray(raw.tasks)||!Array.isArray(raw.applications))throw new Error('Invalid snapshot. Expected PFE Tracker v1 with tasks and applications arrays.');
  if(raw.tasks.length>1000||raw.applications.length>3000)throw new Error('Snapshot is too large.');
  const tasks=unique(raw.tasks.map(t=>({id:clean(t.id,100),title:clean(t.title,200),description:clean(t.description,600),nextAction:clean(t.nextAction,1400),status:TASK_STATUS.includes(t.status)?t.status:'todo',owner:OWNERS.includes(t.owner)?t.owner:'assistant',priority:['urgent','high','normal','low'].includes(t.priority)?t.priority:'normal',due:date(t.due),link:safeLink(t.link)})).filter(t=>t.title));
  const applications=unique(raw.applications.map(a=>({id:clean(a.id,100),company:clean(a.company,150),role:clean(a.role,220),status:STATUS[a.status]?a.status:'unknown',date:date(a.date),channel:clean(a.channel,100),evidence:clean(a.evidence,500),url:safeLink(a.url),postingId:clean(a.postingId,150)})).filter(a=>a.company&&a.role));
  return {version:TRACKER_VERSION,generatedAt:clean(raw.generatedAt,80),tasks,applications};
}
export function mergeSnapshots(previous,incoming){
  if(!previous)return incoming;
  const combine=(a,b)=>{const out=new Map(a.map(x=>[x.id,x]));for(const x of b)out.set(x.id,x);return [...out.values()]};
  return {version:TRACKER_VERSION,generatedAt:incoming.generatedAt||previous.generatedAt,tasks:combine(previous.tasks,incoming.tasks),applications:combine(previous.applications,incoming.applications)};
}
export function getSnapshot(){try{const x=localStorage.getItem(KEY);return x?validateSnapshot(JSON.parse(x)):null}catch{return null}}
const write=s=>{localStorage.setItem(KEY,JSON.stringify(s));document.dispatchEvent(new CustomEvent('pfe:private-snapshot-changed'))};
const $=id=>document.getElementById(id);
const node=(tag,text,cls)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el};
const rank={urgent:0,high:1,normal:2,low:3};
const ownerLabel={assistant:'Sin / assistant',user:'Mohssine',other:'External'};
function render(){
  const root=$('workQueueList');if(!root)return;
  const snapshot=getSnapshot(),tasks=snapshot?.tasks||[],active=tasks.filter(t=>t.status!=='done'&&t.status!=='cancelled');
  root.replaceChildren();$('workQueueCount').textContent=active.length+' open';
  $('workQueueStatus').textContent=snapshot?`${tasks.length} tasks · ${snapshot.applications.length} private application records · imported snapshot ${snapshot.generatedAt?new Date(snapshot.generatedAt).toLocaleString():'(date unavailable)'}`:'No private snapshot imported. Use Import to load the file shared by Sin.';
  $('workQueueExport').disabled=!snapshot;$('workQueueClear').disabled=!snapshot;
  if(!tasks.length){root.append(node('p','Import your private snapshot to see deadlines, pending applications and next actions. It stays in this browser; nothing is uploaded or sent.','empty'));return}
  const sorted=tasks.slice().sort((a,b)=>(['done','cancelled'].includes(a.status)?1:0)-(['done','cancelled'].includes(b.status)?1:0)||rank[a.priority]-rank[b.priority]||(a.due||'9999').localeCompare(b.due||'9999')||a.title.localeCompare(b.title));
  for(const task of sorted){
    const c=node('article',undefined,'card queue-card'+(task.priority==='urgent'?' hot':task.priority==='high'?' urgent':''));
    c.append(node('h3',task.title));const meta=node('div',undefined,'row queue-meta');
    meta.append(node('span',task.priority+' priority','tag '+(task.priority==='urgent'?'bad':task.priority==='high'?'warn':'')),node('span',task.status,'tag '+(task.status==='done'?'good':task.status==='blocked'?'warn':'')),node('span',ownerLabel[task.owner],'tag'));
    if(task.due)meta.append(node('span','Due '+task.due,'tag info'));c.append(meta);
    if(task.description)c.append(node('p',task.description,'row t'));
    if(task.nextAction)c.append(node('p',task.nextAction,'row'));
    const actions=node('div',undefined,'row queue-actions');const label=node('label','Status ');const select=document.createElement('select');select.setAttribute('aria-label','Status of '+task.title);for(const s of TASK_STATUS){const opt=node('option',s);opt.value=s;opt.selected=task.status===s;select.append(opt)};label.append(select);actions.append(label);
    select.addEventListener('change',()=>{try{const state=getSnapshot();if(!state)return;state.tasks=state.tasks.map(t=>t.id===task.id?{...t,status:select.value}:t);write(state);render();}catch(e){$('workQueueStatus').textContent='Could not save locally: '+e.message}});
    if(task.link){const a=node('a','Open source');a.href=task.link;a.target='_blank';a.rel='noopener noreferrer';actions.append(a)}c.append(actions);root.append(c);
  }
}
export function initWorkQueue(){
  if(!$('workQueueList'))return;
  $('workQueueImport').addEventListener('change',async event=>{const file=event.target.files?.[0];if(!file)return;try{if(file.size>MAX_FILE)throw new Error('File must be smaller than 2 MB.');const incoming=validateSnapshot(JSON.parse(await file.text()));write(mergeSnapshots(getSnapshot(),incoming));render();}catch(e){$('workQueueStatus').textContent='Import failed: '+e.message}finally{event.target.value=''}});
  $('workQueueExport').addEventListener('click',()=>{const s=getSnapshot();if(!s)return;const href=URL.createObjectURL(new Blob([JSON.stringify(s,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=href;a.download='pfe-private-tracker.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000)});
  $('workQueueClear').addEventListener('click',()=>{if(!confirm('Remove this imported snapshot from this browser? Export a backup first if needed.'))return;localStorage.removeItem(KEY);document.dispatchEvent(new CustomEvent('pfe:private-snapshot-changed'));render()});
  render();
}
