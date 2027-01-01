/* Pure tracker rules. Keep matching conservative; ambiguous evidence never marks a listing applied. */
export const TRACKER_VERSION = 1;
export const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const COMPANY_SUFFIX = /\b(?:maroc|morocco|group|groupe|sa|sarl|sas|ltd|limited|inc|gmbh)\b/g;
const ALIASES = new Map([['octo', 'nemo'], ['octo technology', 'nemo'], ['nemo technology', 'nemo']]);
export function companyKey(value) {
  const key = normalize(value).replace(/\([^)]*\)/g,' ').replace(/[^a-z0-9]+/g,' ').replace(COMPANY_SUFFIX,' ').replace(/\s+/g,' ').trim();
  return ALIASES.get(key) || key;
}
export const sameCompany = (a,b) => !!companyKey(a) && companyKey(a) === companyKey(b);
const ROLE_STOP = new Set('stage stages pfe stagiaire stagiaires internship internships intern end of studies study etudes fin h f hf fh 2026 2027 de des du la le les et en d l a au aux the and for un une offre offres projet track program programme opportunity opportunities campagne campaign specific role not identified spontaneous spontanee candidature application pre embauche ingenieur engineer engineering junior'.split(' '));
export function roleTokens(s) {return new Set(normalize(s).replace(/full[ -]?stack/g,'fullstack').replace(/back[ -]?end/g,'backend').replace(/front[ -]?end/g,'frontend').replace(/developpeur|developer|developpement|development/g,'dev').replace(/[^a-z0-9+#]+/g,' ').split(' ').filter(t=>t.length>1&&!ROLE_STOP.has(t)));}
export function roleSimilarity(a,b) {
  const A=roleTokens(a), B=roleTokens(b);if(!A.size||!B.size)return null;
  let n=0;for(const v of A)if(B.has(v))n++;
  return n/(A.size+B.size-n);
}
export function roleMatch(a,b) {
  const A=roleTokens(a), B=roleTokens(b);if(!A.size||!B.size)return false;
  // A single shared keyword like Java or DevOps is not evidence of the same requisition.
  if(A.size===1&&B.size===1)return [...A][0]===[...B][0]&&!['dev','java','backend','frontend','fullstack','cloud','devops','software','informatique','data','it','web'].includes([...A][0]);
  const conflicting=(p,q)=>A.has(p)&&B.has(q)||A.has(q)&&B.has(p);
  if(conflicting('backend','frontend')||conflicting('devops','frontend')||conflicting('devops','qa'))return false;
  return (roleSimilarity(a,b)??0)>=0.67;
}
export function postingKey(value) {
  if(!value)return '';
  try {
    const u=new URL(value);if(!['http:','https:'].includes(u.protocol))return '';
    const host=u.hostname.toLowerCase().replace(/^www\./,'');
    const path=u.pathname.replace(/\/+$/,'');
    if(host.endsWith('linkedin.com')){
      const id=path.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)$/)?.[1]||u.searchParams.get('currentJobId');
      if(id)return 'linkedin:job:'+id;
      const activity=path.match(/(?:activity[:-]|urn:li:activity:)(\d+)/)?.[1];if(activity)return 'linkedin:activity:'+activity;
    }
    if(host.endsWith('indeed.com')){const jk=u.searchParams.get('jk')||u.searchParams.get('vjk');if(jk)return 'indeed:'+jk;}
    // Preserve identity-bearing parameters; strip only known analytics parameters.
    const params=[...u.searchParams.entries()].filter(([k])=>!/^utm_|^(?:trk|trackingId|refId|source|from|fbclid|gclid|lipi|midToken)$/i.test(k)).sort(([a],[b])=>a.localeCompare(b));
    return host+path+(params.length?'?'+new URLSearchParams(params):'');
  }catch{return '';}
}
export function samePosting(a,b) {
  if(a.postingId&&b.postingId&&String(a.postingId)===String(b.postingId))return true;
  const x=postingKey(a.url||a.postingUrl),y=postingKey(b.url||b.postingUrl);
  return !!x&&x===y;
}
export const STATUS = {
  interview:{r:0,label:'Interview',cls:'good'}, assessment:{r:1,label:'Assessment',cls:'warn'}, done:{r:2,label:'Assessment completed',cls:'info'},
  viewed:{r:3,label:'Viewed',cls:'info'}, ack:{r:4,label:'Confirmed received',cls:'info'}, applied:{r:5,label:'Submitted / sent',cls:''},
  reported:{r:6,label:'Reported applied',cls:''}, pending:{r:7,label:'Delivery pending',cls:'warn'}, incomplete:{r:8,label:'Incomplete',cls:'warn'},
  draft:{r:8,label:'Draft only',cls:'warn'}, unknown:{r:8,label:'Unverified',cls:'warn'}, rejected:{r:9,label:'Not selected',cls:'bad'},
  bounced:{r:9,label:'Delivery failed',cls:'bad'}, closed:{r:9,label:'Listing closed',cls:'bad'}
};
export function classify(value) {
  const t=normalize(value);
  if(/temporary delivery|retry pending|partial delivery failure/.test(t))return 'pending';
  if(/bounce|undeliver|not delivered|delivery issue|delivery fail|address rejected/.test(t))return 'bounced';
  if(/needs? (?:original|completion)|incomplete|not finished|complete your|completez|not submitted|in.progress.unverified/.test(t))return 'incomplete';
  if(/not (?:yet )?applied|not verified|^unknown$|^unverified$/.test(t))return 'unknown';
  if(/draft|not started/.test(t))return 'draft';
  if(/reject|declin|refus|not selected|not retained|pas retenu|unsuccessful|not moving forward/.test(t))return 'rejected';
  if(/interview|entretien/.test(t))return 'interview';
  if(/assessment completed|test completed|completed .*assessment|assessment.done|test done/.test(t))return 'done';
  if(/assessment|codesignal|online test|test technique/.test(t))return 'assessment';
  if(/viewed|vue par/.test(t))return 'viewed';
  if(/user[- ]reported|you reported|self-report|reported submitted|reported applied/.test(t))return 'reported';
  const cleaned=t.replace(/(?:employer )?receipt (?:unverified|unconfirmed|not confirmed|not independently confirmed)|not employer acknowledg\w*|unverified|unconfirmed/g,' ');
  if(/acknowledg|confirmed received|application received|recu|accuse|confirmed receipt/.test(cleaned))return 'ack';
  if(/closed|expired|no longer accepting/.test(t))return 'closed';
  if(/\b(?:sent|submitted|applied|application registered)\b/.test(t))return 'applied';
  return 'unknown';
}
export const isSubmitted = st=>['interview','assessment','done','viewed','ack','applied','reported','rejected'].includes(st);
export function chooseStatus(current, next, currentDate, nextDate) {
  if(!STATUS[next])return current;
  if(!STATUS[current])return next;
  const newer=!currentDate||!nextDate||nextDate>=currentDate;
  if(!newer)return current;
  if(next==='rejected'||next==='bounced'||next==='closed')return next;
  // A routine receipt does not downgrade an interview or completed assessment.
  if(next==='assessment'&&current==='done')return current;
  if(next==='done'&&current==='assessment')return next;
  if(['rejected','bounced','closed','incomplete','draft','unknown','pending'].includes(current)&&isSubmitted(next))return next;
  if(['unknown','incomplete','draft'].includes(next)&&isSubmitted(current))return current;
  return STATUS[next].r<STATUS[current].r?next:current;
}
export const moroccoDay=(date=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Casablanca',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export const moroccoTime=(date)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Casablanca',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(date));
