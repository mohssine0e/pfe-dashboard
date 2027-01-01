/* Private, local-only work queue and application snapshot. No network I/O. */
import {TRACKER_VERSION, STATUS, postingKey} from './tracker-core.js?v=20270101-4';
const KEY='pfe-dashboard.private-work.v1';
const TASK_STATUS=['todo','in progress','waiting','blocked','done','cancelled'];
const OWNERS=['assistant','user','other'];
const MAX_FILE=2_000_000;
const clean=(v,max=500)=>String(v??'').trim().slice(0,max);
const date=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v))?String(v):'';
const safeLink=v=>{try{const u=new URL(v);return u.protocol==='https:'?u.href:''}catch{return ''}};
const AUDIT_STATUS=['open','closed','unknown'];
// Accept date-only values and explicit ISO timestamps, but no locale-specific ambiguity.
const timestamp=v=>{const s=String(v??'');return /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(s)&&Number.isFinite(Date.parse(s))?s:''};
const time=v=>timestamp(v)?Date.parse(v):-Infinity;
function unique(rows,key=x=>x.id,merge=(a,b)=>a){
  const out=new Map();
  for(const row of rows){const id=key(row);if(id)out.set(id,out.has(id)?merge(out.get(id),row):row);}
  return [...out.values()];
}
const later=(a,b,key)=>time(b[key])>time(a[key])?b:a;
const auditKey=a=>postingKey(a.url)||a.postingId&&'id:'+a.postingId||'';
const auditMatches=(a,b)=>{
  const u=postingKey(a.url||a.postingUrl),v=postingKey(b.url||b.postingUrl);
  if(u&&v)return u===v;
  return !!a.postingId&&!!b.postingId&&String(a.postingId)===String(b.postingId);
};
export function matchOpportunityAudit(offer,audits=[]){
  return audits.filter(a=>auditMatches(offer,a)).reduce((latest,a)=>!latest||time(a.checkedAt)>time(latest.checkedAt)?a:latest,null);
}
export function validateSnapshot(raw){
  if(!raw||typeof raw!=='object'||raw.version!==TRACKER_VERSION||!Array.isArray(raw.tasks)||!Array.isArray(raw.applications)||(raw.opportunityAudits!==undefined&&!Array.isArray(raw.opportunityAudits)))throw new Error('Invalid snapshot. Expected PFE Tracker v1 with tasks and applications arrays.');
  if(raw.tasks.length>1000||raw.applications.length>3000||(raw.opportunityAudits?.length||0)>3000)throw new Error('Snapshot is too large.');
  const tasks=unique(raw.tasks.filter(t=>t&&typeof t==='object').map(t=>({id:clean(t.id,100),title:clean(t.title,200),description:clean(t.description,600),nextAction:clean(t.nextAction,1400),status:TASK_STATUS.includes(t.status)?t.status:'todo',statusUpdatedAt:timestamp(t.statusUpdatedAt),statusSource:t.statusSource==='manual'?'manual':'import',owner:OWNERS.includes(t.owner)?t.owner:'assistant',priority:['urgent','high','normal','low'].includes(t.priority)?t.priority:'normal',due:date(t.due),link:safeLink(t.link)})).filter(t=>t.title));
  const applications=unique(raw.applications.filter(a=>a&&typeof a==='object').map(a=>({id:clean(a.id,100),company:clean(a.company,150),role:clean(a.role,220),status:Object.hasOwn(STATUS,a.status)?a.status:'unknown',date:date(a.date),evidenceAt:timestamp(a.evidenceAt),channel:clean(a.channel,100),evidence:clean(a.evidence,500),url:safeLink(a.url),postingId:clean(a.postingId,150)})).filter(a=>a.company&&a.role),a=>a.id,mergeApplication);
  const opportunityAudits=unique((raw.opportunityAudits||[]).filter(a=>a&&typeof a==='object').map(a=>({url:safeLink(a.url||a.postingUrl),postingId:clean(a.postingId,150),company:clean(a.company,150),role:clean(a.role,220),status:AUDIT_STATUS.includes(a.status)?a.status:'unknown',checkedAt:timestamp(a.checkedAt),evidence:clean(a.evidence,500)})).filter(a=>auditKey(a)&&a.checkedAt),auditKey,(a,b)=>later(a,b,'checkedAt'));
  return {version:TRACKER_VERSION,generatedAt:timestamp(raw.generatedAt),tasks,applications,opportunityAudits};
}
function mergeApplication(a,b){
  // The application evidence date, not import time, determines whether evidence is fresher.
  const oldTime=time(a.evidenceAt||a.date),newTime=time(b.evidenceAt||b.date);
  return newTime>oldTime?b:a;
}
function mergeTask(a,b,newerSnapshot){
  const latest=newerSnapshot?b:a;
  const newerStatus=time(b.statusUpdatedAt)>time(a.statusUpdatedAt);
  // Legacy imports cannot identify manual changes: preserve the old status unless
  // an explicitly dated status is newer. Once manual, accept only later manual edits.
  const accept=newerStatus&&(a.statusSource!=='manual'||b.statusSource==='manual');
  const state=accept?b:a;
  return {...latest,status:state.status,statusSource:state.statusSource,statusUpdatedAt:state.statusUpdatedAt};
}
export function mergeSnapshots(previous,incoming){
  if(!previous)return incoming;
  const newerSnapshot=time(incoming.generatedAt)>=time(previous.generatedAt);
  const merge=(a,b,key,f)=>{const out=new Map(a.map(x=>[key(x),x]));for(const x of b){const id=key(x);out.set(id,out.has(id)?f(out.get(id),x):x);}return [...out.values()];};
  return {version:TRACKER_VERSION,generatedAt:newerSnapshot?incoming.generatedAt||previous.generatedAt:previous.generatedAt,
    tasks:merge(previous.tasks,incoming.tasks,x=>x.id,(a,b)=>mergeTask(a,b,newerSnapshot)),
    applications:merge(previous.applications,incoming.applications,x=>x.id,mergeApplication),
    opportunityAudits:merge(previous.opportunityAudits||[],incoming.opportunityAudits||[],auditKey,(a,b)=>later(a,b,'checkedAt'))};
}
export function getSnapshot(){try{const x=localStorage.getItem(KEY);return x?validateSnapshot(JSON.parse(x)):null}catch{return null}}
const write=s=>{localStorage.setItem(KEY,JSON.stringify(s));document.dispatchEvent(new CustomEvent('pfe:private-snapshot-changed'))};
const $=id=>document.getElementById(id);
const node=(tag,text,cls)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el};
const rank={urgent:0,high:1,normal:2,low:3};
const ownerLabel={assistant:'Sin / assistant',user:'Mohssine',other:'External'};
export function selectTasks(tasks,query='',owner='all',state='open'){
  const q=String(query).toLowerCase().trim();
  return tasks.filter(t=>(!q||[t.title,t.description,t.nextAction].join(' ').toLowerCase().includes(q))&&(owner==='all'||t.owner===owner)&&(state==='all'||(state==='open'?!['done','cancelled'].includes(t.status):t.status===state))).sort((a,b)=>(['done','cancelled'].includes(a.status)?1:0)-(['done','cancelled'].includes(b.status)?1:0)||rank[a.priority]-rank[b.priority]||(a.due||'9999').localeCompare(b.due||'9999')||a.title.localeCompare(b.title));
}
function render(){
  const root=$('workQueueList');if(!root)return;
  const snapshot=getSnapshot(),tasks=snapshot?.tasks||[],active=tasks.filter(t=>!['done','cancelled'].includes(t.status));
  root.replaceChildren();$('workQueueCount').textContent=active.length;
  $('workQueueStatus').textContent=snapshot?`${tasks.length} tasks · ${snapshot.applications.length} attempts · ${snapshot.opportunityAudits?.length||0} opportunity checks · updated ${snapshot.generatedAt?new Date(snapshot.generatedAt).toLocaleDateString():'unknown'}`:'No private snapshot loaded. Import the file from Sin.';
  $('workQueueExport').disabled=!snapshot;$('workQueueClear').disabled=!snapshot;
  const sum=$('taskSummary');if(sum){sum.replaceChildren();for(const [label,n] of [['Open',active.length],['Mine',active.filter(t=>t.owner==='user').length],['Sin',active.filter(t=>t.owner==='assistant').length],['Blocked',active.filter(t=>t.status==='blocked').length]]){const pill=node('div',undefined,'task-count');pill.append(node('b',n),node('span',label));sum.append(pill)}}
  if(!tasks.length){root.append(node('p','Import your JSON snapshot to start tracking deadlines, owners and blockers. It remains in this browser.','empty'));return}
  const sorted=selectTasks(tasks,$('taskSearch')?.value||'',$('taskOwner')?.value||'all',$('taskState')?.value||'open');
  if(!sorted.length){root.append(node('p','No tasks match these filters.','empty'));return}
  for(const task of sorted){
    const c=node('article',undefined,'task-card');c.append(node('span',undefined,'task-indicator '+task.priority));
    const body=node('div',undefined,'task-body');body.append(node('h3',task.title));const meta=node('div',undefined,'task-meta');
    meta.append(node('span',task.priority,'tag '+(task.priority==='urgent'?'bad':task.priority==='high'?'warn':'')),node('span',task.status,'tag '+(task.status==='done'?'good':task.status==='blocked'?'warn':'')));
    if(task.due)meta.append(node('span','Due '+task.due,'tag info'));body.append(meta);
    if(task.description)body.append(node('p',task.description));
    if(task.nextAction||task.link){const details=node('details');details.append(node('summary','Next action'));if(task.nextAction)details.append(node('p',task.nextAction));if(task.link){const link=node('a','Open source');link.href=task.link;link.target='_blank';link.rel='noopener noreferrer';details.append(link)}body.append(details)}c.append(body);
    const controls=node('div',undefined,'task-actions');controls.append(node('span',ownerLabel[task.owner],'task-owner'));const select=document.createElement('select');select.className='task-status-select';select.setAttribute('aria-label','Status of '+task.title);for(const status of TASK_STATUS){const opt=node('option',status);opt.value=status;opt.selected=task.status===status;select.append(opt)};controls.append(select);
    select.addEventListener('change',()=>{try{const state=getSnapshot();if(!state)return;state.tasks=state.tasks.map(t=>t.id===task.id?{...t,status:select.value,statusSource:'manual',statusUpdatedAt:new Date().toISOString()}:t);write(state);render();}catch(e){$('workQueueStatus').textContent='Could not save locally: '+e.message}});
    c.append(controls);root.append(c);
  }
}
export function initWorkQueue(){
  if(!$('workQueueList'))return;
  $('workQueueImport').addEventListener('change',async event=>{const file=event.target.files?.[0];if(!file)return;try{if(file.size>MAX_FILE)throw new Error('File must be smaller than 2 MB.');const incoming=validateSnapshot(JSON.parse(await file.text()));write(mergeSnapshots(getSnapshot(),incoming));render();}catch(e){$('workQueueStatus').textContent='Import failed: '+e.message}finally{event.target.value=''}});
  $('workQueueExport').addEventListener('click',()=>{const s=getSnapshot();if(!s)return;const href=URL.createObjectURL(new Blob([JSON.stringify(s,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=href;a.download='pfe-private-tracker.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000)});
  $('workQueueClear').addEventListener('click',()=>{if(!confirm('Remove this imported snapshot from this browser? Export a backup first if needed.'))return;localStorage.removeItem(KEY);document.dispatchEvent(new CustomEvent('pfe:private-snapshot-changed'));render()});
  for(const id of ['taskSearch','taskOwner','taskState']){const input=$(id);if(input)input.addEventListener(id==='taskSearch'?'input':'change',render)}
  render();
}
