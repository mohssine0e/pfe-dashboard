// PFE dashboard, rebuilt 2026-11-17. Renders everything from shared-state.json
// (main tracker + backupSearch) and applied-evidence.json (Gmail events and the
// email tracker summary). Read-only: no send, apply or mailto controls.

import {companyKey as coKey, sameCompany, roleSimilarity as roleSim, roleMatch, roleTokens, postingKey as urlKey, samePosting, STATUS as ST, classify, isSubmitted, chooseStatus, moroccoDay, moroccoTime} from './tracker-core.js?v=20270101-4';
import {getSnapshot, initWorkQueue, matchOpportunityAudit} from './work-queue.js?v=20270101-4';
const $ = id => document.getElementById(id);
// Times use the viewer's own clock and time zone.
const NOW = new Date();
const TODAY = moroccoDay(NOW); // stable Morocco calendar date

// ---------- text helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const clip = (s, n = 160) => { s = String(s ?? '').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const safeUrl = u => /^https:\/\//i.test(String(u || '').trim()) && !/drive\.google|docs\.google\.com\/document/i.test(u) ? String(u).trim() : '';
const link = (u, label) => { const s = safeUrl(u); return s ? `<a href="${esc(s)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : ''; };
const tag = (t, cls = '') => t ? `<span class="tag ${cls}">${esc(t)}</span>` : '';

const genericRole = r => roleTokens(r).size === 0;

// ---------- dates ----------
const isoDay = s => { const m = String(s || '').match(/(\d{4}-\d{2}-\d{2})/); return m ? m[1] : null; };
const daysUntil = d => Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(TODAY + 'T12:00:00Z')) / 864e5);
const fmtDay = d => { if (!d) return ''; const dt = new Date(d + 'T12:00:00Z'); return dt.toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short', year: dt.getUTCFullYear() !== NOW.getUTCFullYear() ? 'numeric' : undefined, timeZone: 'UTC'}); };
const fmtTime = iso => moroccoTime(iso);
const localDay = iso => moroccoDay(new Date(iso));
function relDays(d) {
  const n = daysUntil(d);
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`;
}
function age(iso) {
  const t = Date.parse(iso); if (!t) return {text: 'unknown', stale: true};
  const h = (NOW - t) / 36e5;
  const text = h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
  return {text, stale: h > 36};
}

// ---------- fit, CV, deadline ----------
const FIT_RANK = {top: 0, strong: 0, high: 0, excellent: 0, good: 1, medium: 1, moderate: 1, possible: 2, check: 2, partial: 2, weak: 3, low: 3};
function fitOf(o) {
  let f = o.fit || (typeof o.compatibilityAssessment === 'object' && o.compatibilityAssessment ? o.compatibilityAssessment.level || o.compatibilityAssessment.fit : o.compatibilityAssessment);
  let m = norm(f).match(/\b(top|strong|high|excellent|good|medium|moderate|possible|partial|weak|low)\b/);
  if (!m) m = norm([o.note, o.reviewNote, o.why].join(' ')).match(/\b(top|strong|high|excellent|good|medium|moderate|weak|low)\b[ -](?:\w+[ -]){0,2}?(?:fit|match)/);
  return m ? m[1] : null;
}
const fitRank = f => f in FIT_RANK ? FIT_RANK[f] : 2.5;
// No fit recorded: estimate from the title against his target stack, and label it as an estimate.
function estFit(o) {
  const t = norm([o.title, o.role].join(' '));
  if (/audit|quant|analyst|\bhr\b|ressources humaines|talent|gps|locali[sz]ation|sap\b|commercial|marketing|finance/.test(t)) return 'weak';
  if (/java|spring|full.?stack|backend|back-end|devops|cloud|platform|react|typescript|microservice|software (engineer|develop)|genie logiciel|developpeur|developer|web/.test(t)) return 'strong';
  return 'medium';
}
const fitTag = (f, est) => !f ? '' : est ? tag('est. ' + f + ' fit (from title)', FIT_RANK[f] === 0 ? 'good' : FIT_RANK[f] >= 3 ? 'bad' : '') : tag(f + ' fit', FIT_RANK[f] === 0 ? 'good' : FIT_RANK[f] === 1 ? 'info' : FIT_RANK[f] >= 3 ? 'bad' : 'warn');
const CV_NAMES = {software: 'General', general: 'General', java: 'Java Backend', backend: 'Java Backend', cloud: 'Cloud & DevOps', devops: 'Cloud & DevOps'};
function cvOf(o) {
  if (o.recommendedCvId && CV_NAMES[o.recommendedCvId]) return CV_NAMES[o.recommendedCvId] + ' CV';
  const t = String(o.recommendedCv || o.cvSelected || o.cvLabel || '');
  if (!t) return o.cvMasterId && CV_NAMES[o.cvMasterId] ? CV_NAMES[o.cvMasterId] + ' CV' : '';
  const n = norm(t);
  const kind = /java|backend/.test(n) ? 'Java Backend' : /devops|cloud/.test(n) ? 'Cloud & DevOps' : 'General';
  const lang = /_fr|french|\bfr\b/.test(n) ? ' (FR)' : /_en|english|\ben\b/.test(n) ? ' (EN)' : '';
  return kind + ' CV' + lang;
}
function deadlineOf(o) {
  const v = isoDay(o.verifiedDeadline);
  if (v) return {day: v, verified: true};
  const u = isoDay(o.unverifiedDeadline) || isoDay(o.deadline);
  return u ? {day: u, verified: false} : null;
}

// ---------- status classification ----------
const KIND_TO_ST = {sent: 'applied', ack: 'ack', viewed: 'viewed', assessment: 'assessment', 'assessment-done': 'done', interview: 'interview', rejected: 'rejected', bounced:'bounced', incomplete:'incomplete', draft:'draft'};

function subApplied(o) {
  const s = String((o.submission && o.submission.status) || '');
  return isSubmitted(classify(s)) ? s : null;
}
const isClosedText = s => /\b(closed|expired|filled|no longer accepting|clotur|ferm[ee])/i.test(norm(s));

// ---------- load ----------
async function getJSON(path) {
  const r = await fetch(path + '?t=' + Date.now(), {cache: 'no-store'});
  if (!r.ok) throw new Error(path + ' HTTP ' + r.status);
  return r.json();
}
let STATE = null, EVID = null, PRIVATE = new Map(); // PRIVATE: sha256(url) -> {status,...}

async function sha(u) {
  const b = new TextEncoder().encode(String(u || '').trim());
  const d = await crypto.subtle.digest('SHA-256', b);
  return [...new Uint8Array(d)].map(n => n.toString(16).padStart(2, '0')).join('');
}

// ---------- model ----------
async function buildModel() {
  const S = STATE, E = EVID || {events: [], emailCampaign: [], emailOffers: []};
  const snapshot = getSnapshot();
  const offers = [];
  const add = (o, origin) => offers.push(o);
  for (const r of S.mainOfferRegistry || []) {
    add({origin: 'main', raw: r, company: r.company, title: r.title || r.role, role: r.role && r.role !== r.title ? r.role : '', url: r.url, postingId: r.postingId,
      source: r.sourceLabel || r.discoverySource || '', location: r.location || '', fit: fitOf(r), cv: cvOf(r), deadline: deadlineOf(r),
      route: r.methodLabel || r.applicationMethod || '', official: r.officialApplicationUrl, next: r.applicationInstructions || r.reviewNote || '',
      titleVerified: !!r.verifiedTitle, verifiedNote: r.listingReviewStatus || '', submitted: subApplied(r), subText: (r.submission && r.submission.status) || '',
      closed: isClosedText(r.listingReviewStatus) || isClosedText(r.submission && r.submission.status), paid: r.remuneration && !/not verified|unconfirmed|unknown|non rémunéré|unpaid|not stated/i.test(r.remuneration) ? r.remuneration : ''});
  }
  const backup = [];
  for (const b of (S.backupSearch && S.backupSearch.offers) || []) {
    const st = String(b.status || '');
    const o = {origin: 'backup', raw: b, company: b.company, title: b.title || b.role, role: b.role && b.role !== b.title ? b.role : '', url: b.link || b.sourceUrl, postingId: b.postingId,
      source: b.source || '', location: b.location || b.city || '', fit: fitOf(b), cv: cvOf(b), deadline: deadlineOf(b),
      route: b.applicationMethod || b.how || '', official: b.officialApplicationUrl, email: b.applicationEmail && b.applicationEmailVerified !== false ? b.applicationEmail : '',
      next: b.nextAction || '', titleVerified: !!b.verifiedTitle, found: b.discoveredAt || b.found || '',
      submitted: b.alreadyApplied === true || /^applied|submitted/i.test(st) ? (st || 'Applied') : null, closed: /closed|expired/i.test(st), backupStatus: st,
      why: b.note || b.why || '',paid:b.remuneration&&!/not verified|unconfirmed|unknown|non rémunéré|unpaid|not stated/i.test(b.remuneration)?b.remuneration:''};
    backup.push(o);
  }
  // Email offers the LinkedIn routine found (private tracker, exported without addresses).
  for (const e of E.emailOffers || []) {
    offers.push({origin: 'email', raw: e, company: e.company, title: e.role || 'PFE', role: '', url: e.sourceUrl, source: e.source || 'LinkedIn post', location: e.city || '',
      fit: fitOf(e), cv: e.recommendedCv ? e.recommendedCv + ' CV' : '', deadline: isoDay(e.deadline) ? {day: isoDay(e.deadline), verified: true} : null,
      route: 'Email application — ' + e.status, next: '', titleVerified: true, found: e.foundAt || ''});
  }

  // ---- applied records ----
  const recs = [];
  for (const a of S.applications || []) {
    recs.push({company: a.company, role: a.role || '', channel: a.channel || '', url: a.postingUrl || a.url || '', postingId: a.postingId || '',
      first: isoDay(a.date), last: isoDay(a.date), st: classify(a.status), statusText: a.status || '', evidence: a.evidenceCategory || a.source || '', events: [], src: 'main'});
  }
  const recFor = (company, role, allowCompanyOnly) => {
    const same = recs.filter(r => sameCompany(r.company, company));
    if (!same.length) return null;
    const matches = same.filter(r=>roleMatch(r.role,role));
    if(matches.length===1)return matches[0];
    if (allowCompanyOnly && genericRole(role)) { const g = same.filter(r => genericRole(r.role)); if (g.length === 1) return g[0]; } // do not attach a generic event to a different specific requisition
    return null;
  };
  const bump = (r, st, day, label, evidence, note) => {
    r.events.push({st, day, label, evidence, note});
    const prior=r.last;
    r.st=chooseStatus(r.st,st,prior,day);
    if (day && (!r.last || day > r.last)) r.last = day;
    if (day && (!r.first || day < r.first)) r.first = day;
  };
  for (const ev of [...(E.events || [])].sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')))) {
    let st = KIND_TO_ST[ev.kind] || 'unknown';
    if (st === 'applied' && ev.evidence === 'reported') st = 'reported';
    let r = recFor(ev.company, ev.role, !ev.role);
    if (!r) { r = {company: ev.company, role: ev.role || '', channel: ev.channel || '', url: '', first: ev.date, last: ev.date, st: st === 'ack' || st === 'viewed' ? st : st, statusText: '', evidence: '', events: [], src: 'gmail'}; recs.push(r); }
    bump(r, st, ev.date, ev.kind, ev.evidence, ev.note);
    if (ev.kind === 'interview' && ev.at) r.interviewAt = ev.at;
    if (ev.kind === 'assessment' && ev.due) r.testDue = ev.due;
    if (ev.kind === 'assessment-done') r.testDone = ev.date;
  }
  for (const c of E.emailCampaign || []) {
    if(!c.sent)continue; // drafts alone are not submitted
    const same = recs.filter(r => sameCompany(r.company, c.company));
    let r = c.role ? recFor(c.company, c.role, false) : same.find(x => /mail/i.test(x.channel) || genericRole(x.role));
    const label = `Email to ${c.sent} contact${c.sent > 1 ? 's' : ''}` + (c.cv?.length ? ' — ' + c.cv.join(', ') + ' CV' : '');
    if (!r) { r = {company: c.company, role: c.role ? clip(c.role, 110) : 'Email application (no specific offer)', channel: c.role ? 'Email (offer in a post)' : 'Email', url: '', first: c.firstSent, last: c.lastSent, st: 'applied', statusText: label, evidence: 'Sent from Gmail (email tracker)', events: [], src: c.role ? 'email-offer' : 'email'}; recs.push(r); }
    else { if (!r.statusText) r.statusText = label; r.emailNote = label; }
    if (c.lastSent && (!r.last || c.lastSent > r.last)) r.last = c.lastSent;
    if (c.replied) bump(r, 'ack', c.lastSent, 'reply', 'verified');
    if(c.bounced && !c.replied) bump(r,'bounced',c.lastSent,'delivery failed','verified');
  }

  // Imported data remains browser-local. Merge exact same posting or clearly matching role; never infer from company alone.
  for (const a of snapshot?.applications || []) {
    const candidate={company:a.company,role:a.role,channel:a.channel,url:a.url,postingId:a.postingId,first:a.date,last:a.date,st:a.status,statusText:ST[a.status]?.label||'Unverified',evidence:a.evidence||'Private import',events:[],src:'snapshot',privateId:a.id};
    let r=recs.find(x=>samePosting(x,candidate));
    if(!r){const candidateMatch=recFor(a.company,a.role,false);if(candidateMatch&&(!candidateMatch.url||!a.url||samePosting(candidateMatch,candidate)))r=candidateMatch;}
    if(r){const older=r.last&&(!a.date||a.date<r.last);if(older&&!a.date)r.events.push({st:a.status,day:null,label:'Private snapshot',evidence:a.evidence});else bump(r,a.status,a.date,'Private snapshot',a.evidence);r.channel ||= a.channel;r.url ||= a.url;if(!older&&r.st===a.status)r.evidence=a.evidence||r.evidence;r.src='snapshot';r.privateId=a.id;r.statusText=ST[r.st]?.label||r.statusText;}
    else recs.push(candidate);
  }

  // ---- private marks ----
  for (const o of [...offers, ...backup]) {
    if (!o.url || !PRIVATE.size) continue;
    const m = PRIVATE.get(await sha(o.url));
    if (m && m.status === 'applied') { o.privateApplied = m.submittedOn || true; }
    if (m && m.status === 'expired') o.privateExpired = true;
  }

  // private applied marks that match no offer on the page still count as applications
  if (PRIVATE.size) {
    const urls = new Set(await Promise.all([...offers, ...backup].map(o => o.url ? sha(o.url) : '')));
    for (const [k, m] of PRIVATE) {
      if (m.status !== 'applied' || urls.has(k) || !m.company) continue;
      if (recFor(m.company, m.role, false)) continue;
      recs.push({company: m.company, role: m.role || '', channel: '', url: m.postingUrl || '', first: m.submittedOn || null, last: m.submittedOn || null, st: 'reported', statusText: 'You marked this applied', evidence: 'Your private mark', events: [], src: 'private'});
    }
  }

  // ---- offer -> applied? ----
  const offerMatch = o => {
    // exact posting first
    let r = recs.find(r => samePosting(r, o));
    if (r) return {r, how: 'same listing'};
    const same = recs.filter(r => sameCompany(r.company, o.company));
    if (!same.length) return null;
    const exact = same.filter(r=>roleMatch(r.role,o.title)||roleMatch(r.role,o.role));
    if(exact.length===1)return {r:exact[0],how:'same company and specific role'};
    return {r:same[0],how:'other or uncertain role at this company',other:true};
  };
  for (const o of [...offers, ...backup]) {
    const m = offerMatch(o);
    o.match = m;
    const explicit = o.submitted || o.privateApplied;
    const viaRecord = m && !m.other && isSubmitted(m.r.st);
    if (m && !m.other && !isSubmitted(m.r.st)) o.unfinished = m.r;
    o.applied = !!(explicit || viaRecord);
    o.otherRoleApplied = !o.applied && m ? m.r : null;
    if (o.applied && !viaRecord) {
      // offer says applied but no record exists: create one so it shows in Applied
      const st = o.privateApplied ? 'reported' : classify(o.submitted);
      const r = {company: o.company, role: o.title + (o.role ? ' — ' + o.role : ''), channel: o.source, url: o.url, first: isoDay(o.privateApplied) || null, last: isoDay(o.privateApplied) || null, st,
        statusText: o.privateApplied ? 'You marked this applied' : o.submitted, evidence: o.privateApplied ? 'Your private mark' : (o.origin === 'backup' ? 'Backup search record' : 'Main tracker'), events: [], src: 'offer'};
      recs.push(r); o.match = {r, how: 'offer record'};
    } else if (o.applied && m) { if (!m.r.url && o.url) m.r.url = o.url; if (!m.r.offerTitle) m.r.offerTitle = o.title; }
    const dl = o.deadline && o.deadline.day;
    o.past = !!(dl && daysUntil(dl) < 0);
    if (!o.fit) o.estFit = estFit(o);
    o.audit=matchOpportunityAudit(o,snapshot?.opportunityAudits);
    const auditCurrent=o.audit&&(!S.lastSyncedAt||Date.parse(o.audit.checkedAt)>=Date.parse(S.lastSyncedAt));
    o.isClosed = !o.applied && (o.privateExpired || o.past || (auditCurrent&&o.audit.status==='closed') || (o.closed&&!(auditCurrent&&o.audit.status==='open')));
  }

  // ---- completion queue (seen, not confirmed) ----
  const queue = [];
  for (const q of S.completionQueue || []) {
    const o = {company: q.company, title: q.role, url: q.originalListingUrl || q.applyUrl, postingId: q.postingId, platform: q.platform, status: q.status, warn: q.fitWarning || q.warning || '', pfe: q.pfeEligible, found: q.discoveredAt, cv: cvOf(q)};
    const m = offerMatch(o);
    const evidence=q.emailEvidence;
    const recognized= evidence?.sourceType==='verified-employer-email' && ['acknowledged','applied','assessment','interview','rejected','expired'].includes(evidence.status);
    const verifiedStatus=recognized?({acknowledged:'ack',applied:'applied',assessment:'assessment',interview:'interview',rejected:'rejected',expired:'closed'}[evidence.status]):null;
    const key=o.url?await sha(o.url):'';const mark=PRIVATE.get(key);
    const st=verifiedStatus || (q.status==='applied-user-reported'||mark?.status==='applied'?'reported':mark?.status==='expired'?'closed':null);
    if(st && (isSubmitted(st)||st==='closed')) {
      if(!(m&&!m.other))recs.push({company:q.company,role:q.role,channel:q.platform,url:o.url,first:isoDay(q.discoveredAt),last:isoDay(evidence?.verifiedAt)||isoDay(q.discoveredAt),st,statusText:ST[st].label,evidence:recognized?'Verified employer email':'Manual report',events:[],src:'queue'});
      continue;
    }
    if (m && !m.other && isSubmitted(m.r.st)) continue; // confirmed employer submission only
    o.audit=matchOpportunityAudit(o,snapshot?.opportunityAudits);
    if(o.audit?.status==='closed'&&(!S.lastSyncedAt||Date.parse(o.audit.checkedAt)>=Date.parse(S.lastSyncedAt)))continue;
    o.status = q.status; o.completion=true; queue.push(o);

  }

  // ---- dedupe applied records (company + role) ----
  const out = [];
  for (const r of recs) {
    const d = out.find(x => samePosting(x,r) || (sameCompany(x.company,r.company) && roleMatch(x.role,r.role) && (!x.url || !r.url || samePosting(x,r))));
    if (d) { for (const e of r.events) d.events.push(e); const next=chooseStatus(d.st,r.st,d.last,r.last); if(next===r.st){d.st=next;if(r.statusText)d.statusText=r.statusText;} if (r.last && (!d.last || r.last > d.last)) d.last = r.last; d.interviewAt ||= r.interviewAt; d.testDue ||= r.testDue; d.testDone ||= r.testDone; d.url ||= r.url; }
    else out.push(r);
  }
  return {offers, backup, recs: out, queue,snapshot};
}

// ---------- render ----------
function deadlineTag(d) {
  if (!d) return tag('no deadline listed');
  const n = daysUntil(d.day);
  const cls = n < 0 ? 'bad' : n <= 3 ? 'bad' : n <= 10 ? 'warn' : '';
  return tag(`Deadline ${fmtDay(d.day)} (${relDays(d.day)})`, cls + ' solid') + ' ' + tag(d.verified ? 'verified' : 'unverified', d.verified ? 'good' : 'warn');
}
function auditedLabel(a){
  if(!a)return '';
  const label=a.status==='open'?'Open when checked':a.status==='closed'?'Closed when checked':'Status unconfirmed';
  return tag(label+' · '+isoDay(a.checkedAt),a.status==='open'?'good':a.status==='closed'?'bad':'warn');
}
function offerCard(o) {
  const urgent = o.deadline && daysUntil(o.deadline.day) <= 7 && daysUntil(o.deadline.day) >= 0;
  const kv = [];
  kv.push(['Apply via', esc(clip(o.route || 'Not stated', 220)) + (o.official && safeUrl(o.official) && urlKey(o.official) !== urlKey(o.url) ? ' — ' + link(o.official, 'official application page') : '')]);
  if (o.email) kv.push(['Email', esc(o.email) + ' (from the public posting)']);
  if(o.audit)kv.push(['Private check',esc(o.audit.evidence||'Listing status recorded locally')]);
  if (o.cv) kv.push(['CV', esc(o.cv)]);
  if (o.next) kv.push(['Next step', esc(clip(o.next, 240))]);
  if (o.why && o.origin === 'backup') kv.push(['Why', esc(clip(o.why, 240))]);
  if (o.otherRoleApplied) kv.push(['Note', `You already applied to ${esc(o.otherRoleApplied.company)} for “${esc(clip(o.otherRoleApplied.role, 80))}”. Check the exact listing before applying; the roles may differ.`]);
  return `<article class="card ${urgent ? 'urgent' : ''}" data-url="${esc(o.url || '')}" data-company="${esc(o.company)}" data-title="${esc(o.title)}">
    <h3><span class="co">${esc(o.company)}</span></h3><p class="offer-title">${esc(o.title)}</p>
    <div class="row">${deadlineTag(o.deadline)} ${auditedLabel(o.audit)} ${fitTag(o.fit || o.estFit, !o.fit)} ${o.location ? tag(clip(o.location, 40)) : ''} ${o.paid ? tag(clip(o.paid,55),'good') : ''}</div>
    <div class="row">Source: ${link(o.url, clip(o.source || 'listing', 60)) || esc(clip(o.source || 'not recorded', 60))} ${tag(o.titleVerified ? 'title verified' : 'title unverified', o.titleVerified ? 'good' : 'warn')}${o.found ? ' · found ' + esc(fmtDay(isoDay(o.found))) : ''}</div>
    <details class="offer-more"><summary>Application details</summary><dl class="kv">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></details>
    <div class="markbar"><button data-mark="applied">I applied</button><button data-mark="expired">Closed</button></div>
  </article>`;
}
const byDeadlineFit = (a, b) => {
  const da = a.deadline ? daysUntil(a.deadline.day) : 9999, db = b.deadline ? daysUntil(b.deadline.day) : 9999;
  const wa = da <= 30 ? da : 1000, wb = db <= 30 ? db : 1000; // near deadlines first
  return wa - wb || fitRank(a.fit || a.estFit) - fitRank(b.fit || b.estFit) || da - db || String(b.found || '').localeCompare(String(a.found || ''));
};

function render(M) {
  const S = STATE, E = EVID;
  const open = M.offers.filter(o => !o.applied && !o.isClosed).sort(byDeadlineFit);
  const bOpen = M.backup.filter(o => !o.applied && !o.isClosed && !M.offers.some(x => !x.isClosed && samePosting(x,o))).sort(byDeadlineFit);
  const closed = [...M.offers, ...M.backup].filter(o => o.isClosed);
  const recs = M.recs;
  const unfinished = recs.filter(r => ['incomplete','draft','unknown','pending'].includes(r.st));
  const isSpec = r => r.src === 'email' && r.st === 'applied' && !r.events.length;
  const spec = recs.filter(isSpec).sort((a, b) => String(b.last || '').localeCompare(String(a.last || '')) || a.company.localeCompare(b.company));
  const active = recs.filter(r => !isSpec(r) && isSubmitted(r.st)&&r.st!=='rejected').sort((a, b) => ST[a.st].r - ST[b.st].r || String(b.last || '').localeCompare(String(a.last || '')));
  const rejected = recs.filter(r => ['rejected','bounced','closed'].includes(r.st)).sort((a, b) => String(b.last || '').localeCompare(String(a.last || '')));

  // ---- Do next ----
  const items = [];
  const historicalStale=age(S.lastSyncedAt).stale;
  for(const task of M.snapshot?.tasks||[]){
    if(['done','cancelled'].includes(task.status)||(!task.due&&task.priority!=='urgent'))continue;
    items.push({when:task.due?task.due+'T23:59:00+01:00':'0000',cls:task.priority==='urgent'?'hot':'urgent',html:`<h3>${esc(task.title)}</h3><div class="row t">${esc(task.description)}</div><div class="row">${task.due?tag('Due '+task.due,'warn'):''} ${tag(task.status)} <a href="#workQueue">Work queue</a></div>`});
  }
  for (const r of recs) {
    if (historicalStale && r.src!=='snapshot') continue;
    if (r.interviewAt && Date.parse(r.interviewAt) > NOW - 2 * 36e5) {
      const note = r.events.find(e => e.st === 'interview' && e.note);
      items.push({when: r.interviewAt, cls: 'hot', html: `<h3>Interview — <span class="co">${esc(r.company)}</span>, ${esc(r.role)}</h3><div class="row t">${esc(fmtTime(r.interviewAt))} (${relDays(localDay(r.interviewAt))})</div>${note ? `<div class="row">${esc(note.note)}</div>` : ''}<div class="row">${tag('seen in Gmail', 'good')}</div>`});
    }
    if (r.testDue && !r.testDone && Date.parse(r.testDue) > NOW) items.push({when: r.testDue, cls: 'hot', html: `<h3>Test — <span class="co">${esc(r.company)}</span>, ${esc(r.role)}</h3><div class="row t">Due ${esc(fmtTime(r.testDue))}</div>`});
  }
  const companiesWithItem = new Set(items.map(i => coKey(i.html.match(/class="co">([^<]*)/)?.[1] || '')));
  for (const p of historicalStale?[]:S.priority || []) {
    const kind = norm(p.kind);
    if (!/interview|deadline|assessment|unfinished|apply/.test(kind)) continue; // follow-ups are waiting, not actions
    const rec = recs.find(r => sameCompany(r.company, p.company));
    if (rec && (rec.testDone || rec.st === 'rejected') && /deadline|assessment/.test(kind)) continue; // already done
    if (/assessment/.test(kind) && /completed|await/i.test(p.task)) continue;
    if (companiesWithItem.has(coKey(p.company))) continue;
    const day = isoDay(p.date);
    if (day && daysUntil(day) < 0) continue;
    items.push({when: day ? day + 'T23:00:00+01:00' : '9999', cls: day && daysUntil(day) <= 3 ? 'urgent' : '', html: `<h3><span class="co">${esc(p.company)}</span></h3><div class="row t">${esc(clip(p.task, 260))}</div><div class="row">${day ? tag(fmtDay(day) + ' (' + relDays(day) + ')', 'solid') : ''} ${tag('from main tracker')}</div>`});
  }
  for (const o of historicalStale?[]:open.concat(bOpen)) {
    if (o.deadline && daysUntil(o.deadline.day) <= 10) items.push({when: o.deadline.day + 'T23:00:00+01:00', cls: daysUntil(o.deadline.day) <= 3 ? 'hot' : 'urgent', html: `<h3>Apply — <span class="co">${esc(o.company)}</span>, ${esc(clip(o.title, 90))}</h3><div class="row">${deadlineTag(o.deadline)} ${auditedLabel(o.audit)} ${fitTag(o.fit)}</div>`});
  }
  if (unfinished.length&&!historicalStale) items.push({when: '9999y', cls: 'urgent', html: `<h3>Finish ${unfinished.length} started application${unfinished.length > 1 ? 's' : ''}</h3><div class="row t">The tracker says these were started but not submitted. Finish them or drop them.</div><ul class="fresh">${unfinished.map(r => `<li><b>${esc(r.company)}</b> — ${r.url && safeUrl(r.url) ? link(r.url, clip(r.role, 80)) : esc(clip(r.role, 80))} <span style="color:var(--muted)">(${esc(clip(r.channel, 30))}${r.first ? ', ' + esc(fmtDay(r.first)) : ''})</span></li>`).join('')}</ul>`});
  const t = E && E.emailTracker;
  if (t && t.draftedNotSent && !age(t.updatedAt).stale) {
    const by = t.draftedNotSentByLanguage || {};
    items.push({when: '9999z', cls: '', html: `<h3>${t.draftedNotSent} application emails drafted in Gmail, not sent</h3><div class="row t">${by.fr ? by.fr + ' French' : ''}${by.fr && by.en ? ', ' : ''}${by.en ? by.en + ' English' : ''}. They wait in your Drafts; nothing sends on its own.</div><div class="row">${tag('email tracker, updated ' + age(t.updatedAt).text)}</div>`});
  }
  items.sort((a, b) => String(a.when).localeCompare(String(b.when)));
  $('nextList').innerHTML = items.length ? items.slice(0,4).map(i => `<article class="card ${i.cls}">${i.html}</article>`).join('') : '<p class="empty">No current confirmed actions. Import your latest private snapshot to see tasks and deadlines.</p>';
  $('nextCount').textContent = items.length ? items.length + ' items' : '';

  // ---- Open ----
  const offerQuery=norm($('searchOffers')?.value||'');const of=$('offerFilter')?.value||'all';
  const filterOffer=o=>(!offerQuery||norm([o.company,o.title,o.role,o.location].join(' ')).includes(offerQuery))&&(of==='all'||of==='verified'&&o.titleVerified||of==='strong'&&fitRank(o.fit||o.estFit)===0||of==='paid'&&!!o.paid);
  const openVisible=open.filter(filterOffer),backupVisible=bOpen.filter(filterOffer);
  $('openList').innerHTML = openVisible.length ? openVisible.map(offerCard).join('') : '<p class="empty">No matching discovered candidates.</p>';
  $('openCount').textContent = open.length;
  const q = M.queue.sort((a, b) => (a.warn ? 1 : 0) - (b.warn ? 1 : 0) || String(b.found || '').localeCompare(String(a.found || '')));
  $('checkSum').textContent = `Seen but not confirmed (${q.length})`;
  $('checkCount').textContent=q.length;
  $('checkList').innerHTML = q.filter(o=>!offerQuery||norm([o.company,o.title,o.platform].join(' ')).includes(offerQuery)).map(o => `<article class="card"><h3><span class="co">${esc(o.company)}</span> — ${esc(o.title)}</h3><div class="row">${link(o.url, o.platform || 'listing') || esc(o.platform || '')} ${tag(String(o.status).replace(/-/g, ' '))} ${auditedLabel(o.audit)} ${o.warn ? tag('fit warning', 'warn') : ''} ${o.pfe === false ? tag('not a PFE', 'bad') : ''}</div>${o.warn ? `<div class="row">${esc(clip(o.warn, 200))}</div>` : ''}</article>`).join('');

  // Private audit history is deliberately separate from application records.
  const audits=(M.snapshot?.opportunityAudits||[]).slice().sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt));
  $('auditCount').textContent=audits.length;
  const auditVisible=audits.filter(a=>!offerQuery||norm([a.company,a.role,a.url,a.evidence].join(' ')).includes(offerQuery));
  $('auditList').innerHTML=auditVisible.length?auditVisible.map(a=>`<article class="card"><h3>${esc(a.company||'Listing audit')}</h3><p class="offer-title">${esc(a.role||a.postingId||a.url||'Opportunity')}</p><div class="row">${auditedLabel(a)} ${link(a.url,'Original listing')}</div><p class="muted">${esc(a.evidence||'Evidence not supplied')}</p></article>`).join(''):'<p class="empty">No matching private listing checks. Import a snapshot with opportunity audits to review them.</p>';

  // ---- Backup ----
  $('backupList').innerHTML = backupVisible.length ? backupVisible.map(offerCard).join('') : '<p class="empty">No additional offers found yet.</p>';
  const bu = S.backupSearch && S.backupSearch.updatedAt;
  $('backupCount').textContent = bOpen.length;

  // ---- Applied ----
  const row = r => {
    const s = ST[r.st] || ST.unknown;
    const evs = r.events.slice().sort((a, b) => String(b.day).localeCompare(String(a.day)));
    const ev=norm(r.evidence).replace(/unverified|unconfirmed|not employer/g,' ');
    const ver=r.src==='snapshot'?tag('private snapshot','info'):r.st==='reported'||/user|self.report|you said/.test(ev)?tag('reported'):r.events.some(e=>e.evidence==='verified')||/verified|gmail|employer|confirm|sent label|sent from|portal/.test(ev)?tag('verified','good'):tag('unverified','warn');
    const detail=[r.src==='snapshot'?r.evidence:'',r.statusText&&r.statusText!==s.label?r.statusText:'',r.emailNote,...evs.filter(e=>e.note).map(e=>e.note)].filter(Boolean);
    return `<tr><td><b>${esc(r.company)}</b><br><span style="color:var(--muted)">${r.url&&safeUrl(r.url)?link(r.url,clip(r.role||r.offerTitle||'Listing',100)):esc(clip(r.role||r.offerTitle||'Role not recorded',100))}</span></td><td>${tag(s.label,s.cls)} ${ver}${detail.length?`<details><summary>Evidence & notes</summary><div>${[...new Set(detail)].map(esc).join('<br>')}</div></details>`:''}</td><td>${esc(clip(r.channel||'—',40))}</td><td>${r.last?esc(fmtDay(r.last)):'—'}</td></tr>`;
  };
  const table=rs=>`<table class="table"><thead><tr><th>Company / Role</th><th>Status / Evidence</th><th>Channel</th><th>Last activity</th></tr></thead><tbody>${rs.map(row).join('')}</tbody></table>`;
  const aq=norm($('searchApplications')?.value||'');const af=$('applicationFilter')?.value||'all';
  const scope=$('applicationScope')?.value||'all',sort=$('applicationSort')?.value||'recent';
  const scoped = recs.filter(r=>scope==='all'||(scope==='private'?r.src==='snapshot':r.src!=='snapshot'));
  const matched=scoped.filter(r=>(!aq||norm([r.company,r.role,r.channel,r.statusText,r.evidence].join(' ')).includes(aq))&&(af==='all'||r.st===af));
  const recentSort=(a,b)=>String(b.last||'').localeCompare(String(a.last||''))||a.company.localeCompare(b.company);
  matched.sort(sort==='company'?(a,b)=>a.company.localeCompare(b.company)||recentSort(a,b):sort==='stage'?(a,b)=>(ST[a.st]?.r??8)-(ST[b.st]?.r??8)||recentSort(a,b):recentSort);
  const pageCount=Math.max(1,Math.ceil(matched.length/PAGE_SIZE));applicationPage=Math.max(1,Math.min(applicationPage,pageCount));const offset=(applicationPage-1)*PAGE_SIZE;
  $('appliedActive').innerHTML=matched.length?table(matched.slice(offset,offset+PAGE_SIZE)):'<p class="empty">No matching application records.</p>';
  $('applicationResults').textContent=`${matched.length} matching records`;
  $('applicationPagination').innerHTML=`<button data-page="prev" ${applicationPage===1?'disabled':''}>← Earlier</button><span>${matched.length?offset+1:0}–${Math.min(offset+PAGE_SIZE,matched.length)} of ${matched.length}</span><button data-page="next" ${applicationPage===pageCount?'disabled':''}>Later →</button>`;
  $('appliedCount').textContent=recs.length;
  $('applicationSummary').innerHTML=[['all','All'],['ack','Received'],['interview','Interview'],['assessment','Assessment'],['applied','Submitted'],['bounced','Failed'],['rejected','Rejected']].map(([key,label])=>`<button class="status-chip" data-status-filter="${key}" aria-pressed="${af===key}">${label}<b>${key==='all'?scoped.length:scoped.filter(r=>r.st===key).length}</b></button>`).join('');
  $('privateCoverage').textContent=M.snapshot?`${M.snapshot.applications.length} recent private records, plus historical archive (not a lifetime unique count).`:'Historical archive only. Import the current private snapshot for recent records.';

  // ---- Closed ----
  $('closedSum').textContent = `Closed or past deadline (${closed.length})`;
  $('closedList').innerHTML = closed.filter(o=>!offerQuery||norm([o.company,o.title,o.role].join(' ')).includes(offerQuery)).map(o => `<article class="card"><h3><span class="co">${esc(o.company)}</span> — ${esc(o.title)}</h3><div class="row">${o.deadline ? deadlineTag(o.deadline) : ''} ${o.privateExpired ? tag('you marked closed') : o.closed ? tag('listing closed') : ''} ${auditedLabel(o.audit)} ${link(o.url, 'listing')}</div></article>`).join('') || '<p class="empty">None.</p>';

  // ---- Focused overview: private snapshot when available; archive is clearly separate ----
  const snapshot=M.snapshot,taskRows=snapshot?.tasks||[],openTasks=taskRows.filter(t=>!['done','cancelled'].includes(t.status));
  const scopeRows=snapshot?snapshot.applications.map(a=>({st:a.status,company:a.company,role:a.role,last:a.date,channel:a.channel})):recs;
  const attemptCount=scopeRows.length,failed=scopeRows.filter(r=>r.st==='bounced').length,received=scopeRows.filter(r=>r.st==='ack').length;
  const attention=snapshot?openTasks.filter(t=>t.status==='blocked'||t.priority==='urgent').length:unfinished.length+q.length;
  $('stats').innerHTML=[[attemptCount,snapshot?'Recent attempts':'Tracked applications',snapshot?'Private snapshot':'Historical archive'],[snapshot?openTasks.length:open.length+bOpen.length,snapshot?'Open tasks':'Discovered candidates',snapshot?'In your work queue':'Recheck before applying'],[attention,'Needs attention',snapshot?'Blocked or urgent tasks':'Historical verification'],[received,'Received',`${failed} delivery failures`]].map(([n,l,sub])=>`<div class="stat"><b>${n}</b><span>${l}</span><small>${sub}</small></div>`).join('');
  const pipelineGroups=[['Advanced',['interview','assessment','done','viewed'],'var(--accent)'],['Received',['ack'],'var(--good)'],['Submitted',['applied','reported'],'var(--info)'],['Needs verification',['incomplete','unknown','draft','pending'],'var(--warn)'],['Closed / failed',['rejected','bounced','closed'],'var(--bad)']].map(([name,states,color])=>({name,color,count:scopeRows.filter(r=>states.includes(r.st)).length}));
  $('pipelineSummary').innerHTML=`<div class="pipeline-total"><strong>${attemptCount}</strong><span>${snapshot?'recent attempts':'historical records'}</span></div><div class="stacked-bar" role="img" aria-label="Application stage distribution">${pipelineGroups.filter(g=>g.count).map(g=>`<span style="flex:${g.count};background:${g.color}" title="${esc(g.name)} ${g.count}"></span>`).join('')}</div>${pipelineGroups.map(g=>`<div class="pipeline-line"><i class="legend-dot" style="background:${g.color}"></i>${g.name}<b>${g.count}</b></div>`).join('')}`;
  $('snapshotBanner').innerHTML=snapshot?`<span class="banner-icon"><svg><use href="#i-lock"/></svg></span><div><strong>Private snapshot loaded</strong><p>Updated ${esc(snapshot.generatedAt?fmtTime(snapshot.generatedAt):'unknown')} · local browser only</p></div><a href="#workQueue" class="secondary-button">Manage data <svg><use href="#i-arrow"/></svg></a>`:`<span class="banner-icon"><svg><use href="#i-lock"/></svg></span><div><strong>Private tracker not imported</strong><p>Historical records only. Import your latest work and applications.</p></div><a href="#workQueue" class="secondary-button">Import JSON <svg><use href="#i-arrow"/></svg></a>`;
  $('recentActivity').innerHTML=scopeRows.slice().sort((a,b)=>String(b.last||'').localeCompare(String(a.last||''))).slice(0,5).map(r=>`<div class="recent-row"><div><b>${esc(r.company)}</b><small>${esc(clip(r.role,80))}</small></div>${tag(ST[r.st]?.label||'Unknown',ST[r.st]?.cls)}<time>${r.last?esc(fmtDay(r.last)):'—'}</time></div>`).join('')||'<p class="empty">No activity yet.</p>';
  $('badgeApps').textContent=recs.length;$('badgeOffers').textContent=open.length+bOpen.length;$('badgeTasks').textContent=snapshot?openTasks.length:'';
  $('offerFreshness').textContent=historicalStale?`Historical discovery snapshot (${age(S.lastSyncedAt).text}); do not treat these as verified live vacancies. Check the original listing and existing application before applying.`:'Verify source and application history before acting.';

  // ---- Freshness ----
  const fr = [];
  const line = (label, iso, extra) => { const a = age(iso); fr.push(`<li><b>${label}:</b> ${iso ? esc(fmtTime(iso)) + ' — ' + a.text : 'unknown'} ${iso && a.stale ? tag('stale', 'warn') : ''}${extra ? ' <span style="color:var(--muted)">' + esc(extra) + '</span>' : ''}</li>`); };
  line('Main tracker (ChatGPT) last sync', S.lastSyncedAt);
  if (S.gmailVerification) line('Gmail snapshot last verified', S.gmailVerification.lastVerifiedAt, clip(S.gmailVerification.scope, 200));
  if (E && E.gmail) line('Gmail application notices checked by Maya', E.gmail.checkedAt, clip(E.gmail.scope, 200));
  if (E && E.emailTracker && E.emailTracker.updatedAt) line('Email applications tracker', E.emailTracker.updatedAt, `${E.emailTracker.sent} sent, ${E.emailTracker.draftedNotSent} drafted`);
  if (bu) line('Backup search (Maya)', bu);
  if (!E) fr.push('<li class="err">applied-evidence.json did not load: email and Gmail evidence is missing from this view.</li>');
  $('freshList').innerHTML = fr.join('');
  $('siteList').innerHTML = (S.sourcesChecked || []).map(s => `<li>${link(s.url, s.label) || esc(s.label)} — ${s.checkedAt ? esc(fmtTime(s.checkedAt)) + ' (' + age(s.checkedAt).text + ')' : 'not recorded'} ${tag(s.status || '', s.status === 'ok' ? 'good' : 'warn')}</li>`).join('') || '<li>None recorded.</li>';
  const stale=age(S.lastSyncedAt);
  if($('dataFreshness')){$('dataFreshness').textContent=M.snapshot?'Private snapshot loaded':(stale.stale?'Historical snapshot · ':'Snapshot · ')+stale.text;$('dataFreshness').classList.toggle('stale',!M.snapshot&&stale.stale);}
  $('foot').textContent = `Archive last synced ${S.lastSyncedAt||'unknown'}; ${M.snapshot?'private snapshot imported locally.':'no private snapshot imported.'} This is not a live search.`;
  window.__dash = {open: open.length, backup: bOpen.length, applied: active.length + spec.length + rejected.length, spec: spec.length, unfinished: unfinished.length, active: active.length, rejected: rejected.length, closed: closed.length, queue: q.length, next: items.length};
  document.dispatchEvent(new CustomEvent('dash:rendered'));
}

const PAGE_SIZE=15;let applicationPage=1;let LAST_MODEL=null,renderSeq=0;
async function refresh() {
  try { const id=++renderSeq;const m=await buildModel();if(id===renderSeq){LAST_MODEL=m;render(m);} }
  catch (e) { console.error(e); $('loadError').innerHTML = `<p class="notice err">Could not render the dashboard: ${esc(e.message)}</p>`; }
}

async function start() {
  try {
    const [s, e] = await Promise.allSettled([getJSON('./shared-state.json'), getJSON('./applied-evidence.json')]);
    if (s.status !== 'fulfilled') throw s.reason;
    STATE = s.value; EVID = e.status === 'fulfilled' ? e.value : null;
  } catch (e) {
    $('loadError').innerHTML = `<p class="notice err">Could not load the tracker data (${esc(e.message)}). Nothing below is current.</p>`;
    return;
  }
  await refresh();
}

// private applied marks (private.js) call this with a Map of sha256(url) -> mark
window.dashSetPrivate = async (map, signedIn) => {
  PRIVATE = map || new Map();
  document.body.classList.toggle('signed', !!signedIn);
  if (STATE) await refresh();
};
for(const id of ['searchOffers','offerFilter','searchApplications','applicationFilter','applicationScope','applicationSort']){const input=$(id);if(input)input.addEventListener(input.tagName==='SELECT'?'change':'input',()=>{applicationPage=1;if(LAST_MODEL)render(LAST_MODEL);});}
$('applicationPagination').addEventListener('click',e=>{const b=e.target.closest('button[data-page]');if(!b||b.disabled||!LAST_MODEL)return;applicationPage+=b.dataset.page==='next'?1:-1;render(LAST_MODEL);});
$('applicationSummary').addEventListener('click',e=>{const b=e.target.closest('button[data-status-filter]');if(!b||!LAST_MODEL)return;$('applicationFilter').value=b.dataset.statusFilter;applicationPage=1;render(LAST_MODEL);});
document.addEventListener('pfe:private-snapshot-changed',()=>STATE&&refresh());
initWorkQueue();
start();
