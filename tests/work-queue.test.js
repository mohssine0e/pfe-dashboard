import test from 'node:test';import assert from 'node:assert/strict';import {validateSnapshot,mergeSnapshots,matchOpportunityAudit} from '../work-queue.js';
test('requires valid version and arrays',()=>assert.throws(()=>validateSnapshot({tasks:[]}),/Invalid snapshot/));
test('validates status and URL and retains no unknown fields',()=>{const s=validateSnapshot({version:1,tasks:[{id:'t',title:'Example',status:'nonsense',link:'javascript:alert(1)',privateField:'discard'}],applications:[{id:'a',company:'Example',role:'Dev',status:'bounced'}]});assert.equal(s.tasks[0].status,'todo');assert.equal(s.tasks[0].link,'');assert.equal(s.tasks[0].privateField,undefined);assert.equal(s.applications[0].status,'bounced')});
test('repeat import merges stable ids, no duplicate rows',()=>{const s=validateSnapshot({version:1,tasks:[{id:'t',title:'A',status:'todo'}],applications:[]});const next=validateSnapshot({version:1,tasks:[{id:'t',title:'A updated',status:'done'}],applications:[{id:'1',company:'C',role:'R',status:'applied'}]});const result=mergeSnapshots(s,next);assert.equal(result.tasks.length,1);assert.equal(result.tasks[0].status,'todo');assert.equal(result.tasks[0].title,'A updated');assert.equal(result.applications.length,1)});

const snap=(generatedAt,tasks=[],applications=[],opportunityAudits=[])=>validateSnapshot({version:1,generatedAt,tasks,applications,opportunityAudits});
test('legacy imports preserve saved status and all records, with no version/key migration',()=>{
 const old=validateSnapshot({version:1,tasks:[{id:'x',title:'Saved',status:'done'}],applications:[{id:'a',company:'Example',role:'PFE',status:'applied',date:'2027-01-03'}]});
 const newer=snap('2027-01-05T12:00:00Z',[{id:'x',title:'Updated details',status:'todo'}]);
 const merged=mergeSnapshots(old,newer);
 assert.equal(merged.tasks[0].status,'done');assert.equal(merged.tasks[0].title,'Updated details');assert.equal(merged.applications.length,1);assert.equal(merged.version,1);
});
test('manual status wins over automated status; newer explicit manual change is accepted',()=>{
 const old=snap('2027-01-01T00:00:00Z',[{id:'t',title:'Example',status:'done',statusSource:'manual',statusUpdatedAt:'2027-01-01T10:00:00Z'}]);
 const next=snap('2027-01-03T00:00:00Z',[{id:'t',title:'Updated',status:'blocked',statusUpdatedAt:'2027-01-02T00:00:00Z'}]);
 const preserved=mergeSnapshots(old,next);
 assert.equal(preserved.tasks[0].status,'done');assert.equal(preserved.tasks[0].title,'Updated');assert.equal(preserved.tasks[0].statusSource,'manual');
 const manual=snap('2027-01-04T00:00:00Z',[{id:'t',title:'Manual',status:'todo',statusSource:'manual',statusUpdatedAt:'2027-01-04T00:00:00Z'}]);
 assert.equal(mergeSnapshots(preserved,manual).tasks[0].status,'todo');
});
test('newer dated automated status is accepted if not manually overridden',()=>{
 const a=snap('2027-01-01T00:00:00Z',[{id:'x',title:'Example',status:'todo',statusUpdatedAt:'2027-01-01T00:00:00Z'}]);
 const b=snap('2027-01-02T00:00:00Z',[{id:'x',title:'Example',status:'done',statusUpdatedAt:'2027-01-02T00:00:00Z'}]);
 assert.equal(mergeSnapshots(a,b).tasks[0].status,'done');
});
test('late import cannot replace newer application evidence or snapshot date',()=>{
 const row={id:'a',company:'Example',role:'PFE'};
 const a=snap('2027-01-06T00:00:00Z',[],[{...row,status:'interview',date:'2027-01-06',evidence:'Newer'}]);
 const b=snap('2027-01-05T00:00:00Z',[],[{...row,status:'bounced',date:'2027-01-05',evidence:'Older'}]);
 const c=mergeSnapshots(a,b);assert.equal(c.applications[0].status,'interview');assert.equal(c.applications[0].evidence,'Newer');assert.equal(c.generatedAt,a.generatedAt);
 const d=snap('2027-01-07T00:00:00Z',[],[{...row,status:'rejected',date:'2027-01-07',evidence:'Latest'}]);assert.equal(mergeSnapshots(c,d).applications[0].status,'rejected');
});
test('opportunity audit matches exact listing URL and never creates application records',()=>{
 const old=snap('2027-01-01T00:00:00Z',[],[],[{url:'https://www.linkedin.com/jobs/view/12345?utm_campaign=test',status:'open',checkedAt:'2027-01-01',evidence:'Listing live'}]);
 const later=snap('2027-01-02T00:00:00Z',[],[],[{url:'https://linkedin.com/jobs/view/12345/',status:'closed',checkedAt:'2027-01-02',evidence:'Closed listing'},{url:'https://linkedin.com/jobs/view/12346',status:'open',checkedAt:'2027-01-02'}]);
 const merged=mergeSnapshots(old,later);assert.equal(merged.applications.length,0);assert.equal(merged.opportunityAudits.length,2);
 assert.equal(matchOpportunityAudit({url:'https://linkedin.com/jobs/view/title-12345'},merged.opportunityAudits).status,'closed');
 assert.equal(matchOpportunityAudit({url:'https://linkedin.com/jobs/view/12346'},merged.opportunityAudits).status,'open');
 assert.equal(matchOpportunityAudit({url:'https://linkedin.com/jobs/view/12347'},merged.opportunityAudits),null);
 assert.equal(mergeSnapshots(merged,old).opportunityAudits[0].status,'closed');
});
test('audit validation discards unsafe URLs and missing check dates',()=>{
 const s=snap('2027-01-02',[],[],[{url:'javascript:alert(1)',checkedAt:'2027-01-02',status:'open'},{url:'https://example.org/job/1',checkedAt:'bad',status:'closed'},{url:'https://example.org/job/2',checkedAt:'2027-01-02',status:'unknown',token:'not retained'}]);
 assert.equal(s.opportunityAudits.length,1);assert.equal(s.opportunityAudits[0].token,undefined);
});
