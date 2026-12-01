/* ================= constants ================= */
const CONDITIONS=["Availability of materials (RMC, steel, dry materials)","Issue of GFC drawings / design decisions","Monsoon and adverse weather conditions","Pandemic or force majeure events","Local disturbances / statutory restrictions","Legal stoppages / statutory permissions","Seasonal labour shortage","Site logistics and access constraints","Delays due to MEP or other agency works","Delays in statutory inspections and approvals","Holidays will be added and schedule will be revised accordingly"];
const HCATS=["Materials (RMC, steel, dry materials)","GFC drawings / design decisions","Monsoon / weather","Force majeure","Local disturbances / statutory restrictions","Legal stoppage / permissions","Labour shortage","Site logistics / access","MEP or other agency works","Statutory inspections / approvals","Holiday","Other"];
const STAGES=[{k:"shuttering",n:"Shuttering"},{k:"reinforcement",n:"Reinforcement"},{k:"mep",n:"MEP sleeves & conduits"},{k:"prepour",n:"Pre-pour checks"},{k:"concreting",n:"Concreting"},{k:"cast",n:"Cast"}];
const CHECKS=[{k:"shutter",n:"Shuttering, props & levels checked"},{k:"steel",n:"Reinforcement checked by structural consultant"},{k:"cover",n:"Cover blocks & chairs in place"},{k:"mep",n:"MEP sleeves, conduits & inserts in place"},{k:"rmc",n:"RMC order & pump confirmed"},{k:"cubes",n:"Cube moulds & slump cone ready"},{k:"card",n:"Pour card signed"}];
const ACTS=[{k:"block",n:"Blockwork"},{k:"elec",n:"Electrical conduits"},{k:"plumb",n:"Plumbing"},{k:"iplaster",n:"Internal plaster"},{k:"wproof",n:"Waterproofing"},{k:"eplaster",n:"External plaster"},{k:"floor",n:"Flooring & tiling"},{k:"doors",n:"Doors & windows"},{k:"paint",n:"Painting"}];
const MATS=[{k:"rmc",n:"RMC",u:"m³"},{k:"steel",n:"Reinforcement steel",u:"MT"},{k:"cement",n:"Cement",u:"bags"},{k:"blocks",n:"AAC blocks",u:"nos"},{k:"sand",n:"Sand",u:"brass"},{k:"agg",n:"Aggregate",u:"brass"},{k:"other",n:"Other",u:""}];
const DEFAULT_TRADES=["Carpenter","Steel fixer","Helper / labour","Mason","Welder","Excavator operator"];
const WEATHER=["Clear","Light rain","Heavy rain — work stopped"];
const VIEWS=[["overview","Overview"],["stacks","Buildings"],["reports","Reports"],["dpr","Daily reports"],["slabs","Slab cycle"],["works","Floor-wise works"],["materials","Materials"],["deliveries","Deliveries"],["pours","Pours & cubes"],["issues","Hindrances"],["today","Staff view"]];
// Site Engineers and the Site Team (can update, not the Site Head) start on the simple Today page
// and see only that tab, unless they choose to open the full dashboard on this phone.
// Everyone on site, the Site Head too (Rafi Sir, 1 Dec 2026), opens on the simple Today page; the full dashboard is a
// tap away ("Full dashboard") and "Simple view" brings them back. Admin and Management open on the Overview.
let SHOW_ALL=false;try{SHOW_ALL=localStorage.getItem("dsSiteFull")==="1";}catch(e){}
const SITE_ROLES=["site_head","site_engineer","site_team"];
const siteRole=()=>SITE_ROLES.includes(S.role);
const staffMode=()=>S.canWrite!==false&&(!S.canEdit||siteRole())&&!SHOW_ALL;
const navViews=()=>staffMode()?[["today","Today"],["deliveries","Deliveries"]]:siteRole()?[...VIEWS,["simple","Simple view"]]:VIEWS;
const homeView=()=>staffMode()?"today":"overview";
document.getElementById("conds").innerHTML=CONDITIONS.map(c=>`<li>${c}</li>`).join("");

/* ---- site screens in Hindi or Marathi (Rafi Sir, 1 Dec 2026). Labels only: what is saved stays in English. ---- */
const LANGS=[["en","English"],["hi","हिंदी"],["mr","मराठी"]];
let LANG="en";try{LANG=localStorage.getItem("dsSiteLang")||"en";}catch(e){}
const TR={
"Request material":["सामान मंगाएं","साहित्य मागवा"],
"Steel, RMC, cement, anything":["स्टील, RMC, सीमेंट, कुछ भी","स्टील, RMC, सिमेंट, काहीही"],
"Material came in":["सामान आया","साहित्य आले"],
"Photo of the challan":["चालान की फोटो","चलनाचा फोटो"],
"Daily report":["दैनिक रिपोर्ट","दैनिक अहवाल"],
"Daily report ✓":["दैनिक रिपोर्ट ✓","दैनिक अहवाल ✓"],
"Workers and work done today":["आज के मज़दूर और काम","आजचे कामगार आणि काम"],
"Same as yesterday, change what is different":["कल जैसा, जो बदला वो बदलें","कालसारखे, जे बदलले ते बदला"],
"Report a problem":["समस्या बताएं","अडचण कळवा"],
"With a photo":["फोटो के साथ","फोटोसह"],
"Deliveries expected":["आने वाली डिलीवरी","येणाऱ्या डिलिव्हरी"],
"It came":["आ गया","आले"],
"Slab work":["स्लैब का काम","स्लॅबचे काम"],
"Tap the stage each slab has reached today.":["आज हर स्लैब किस स्टेज पर पहुंचा, उस पर टैप करें।","आज प्रत्येक स्लॅब कोणत्या टप्प्यावर आला ते टॅप करा."],
"All slabs are cast.":["सारे स्लैब ढल गए।","सर्व स्लॅब ओतले गेले."],
"Your requests":["आपकी मांगें","तुमच्या मागण्या"],
"Done today":["आज हुआ","आज झाले"],
"Nothing entered yet today.":["आज अभी कुछ नहीं भरा।","आज अजून काही भरले नाही."],
"Log material used":["इस्तेमाल हुआ सामान लिखें","वापरलेले साहित्य नोंदवा"],
"Open the full dashboard":["पूरा डैशबोर्ड खोलें","पूर्ण डॅशबोर्ड उघडा"],
"Tap what you need. The daily report is due by 6 pm.":["जो चाहिए उस पर टैप करें। दैनिक रिपोर्ट शाम 6 बजे तक भेजें।","हवे ते टॅप करा. दैनिक अहवाल संध्याकाळी 6 पर्यंत पाठवा."],
"Daily report done. Keep updating as work moves.":["दैनिक रिपोर्ट भेज दी। काम बढ़ने पर अपडेट करते रहें।","दैनिक अहवाल पाठवला. काम पुढे जाईल तसे अपडेट करा."],
"Now":["अभी","आता"],
"Not started":["शुरू नहीं हुआ","सुरू झाले नाही"],
"Shuttering":["शटरिंग","शटरिंग"],"Steel fixing":["स्टील बांधना","स्टील बांधणी"],"MEP sleeves":["MEP स्लीव","MEP स्लीव्ह"],"Pre-pour checks":["ढलाई से पहले जांच","ओतण्यापूर्वी तपासणी"],"Concreting":["कंक्रीट","काँक्रीटिंग"],"Cast":["ढलाई पूरी","ओतले"],
"Cube tests due":["क्यूब टेस्ट बाकी","क्यूब टेस्ट बाकी"],"Enter result":["नतीजा भरें","निकाल भरा"],
"Today's report":["आज की रिपोर्ट","आजचा अहवाल"],
"Filled from yesterday's report. Change only what is different, then send.":["कल की रिपोर्ट से भरा है। जो अलग है सिर्फ वो बदलें, फिर भेजें।","कालच्या अहवालातून भरले आहे. जे वेगळे आहे तेच बदला, मग पाठवा."],
"Today's report is already sent. Change anything and save again.":["आज की रिपोर्ट भेजी जा चुकी है। कुछ भी बदलें और फिर सेव करें।","आजचा अहवाल पाठवला आहे. काहीही बदला आणि पुन्हा सेव्ह करा."],
"Weather":["मौसम","हवामान"],"Clear":["साफ़","स्वच्छ"],"Light rain":["हल्की बारिश","हलका पाऊस"],"Heavy rain":["तेज़ बारिश","जोरदार पाऊस"],
"Workers on site":["साइट पर मज़दूर","साइटवर कामगार"],"Total":["कुल","एकूण"],
"Carpenter":["कारपेंटर","सुतार"],"Steel fixer":["स्टील फिटर","स्टील फिटर"],"Helper / labour":["हेल्पर / मज़दूर","हेल्पर / मजूर"],"Mason":["मिस्त्री","गवंडी"],"Welder":["वेल्डर","वेल्डर"],"Excavator operator":["एक्सकेवेटर ऑपरेटर","एक्स्कॅव्हेटर ऑपरेटर"],"All workers":["सभी मज़दूर","सर्व कामगार"],
"Work done today":["आज का काम","आजचे काम"],"Tap the work that happened. Yesterday's work is already ticked.":["जो काम हुआ उस पर टैप करें। कल का काम पहले से टिक है।","जे काम झाले ते टॅप करा. कालचे काम आधीच टिक आहे."],
"Other work (one per line)":["और काम (हर लाइन में एक)","इतर काम (प्रत्येक ओळीत एक)"],
"Site-wide":["पूरी साइट","संपूर्ण साइट"],
"Any problem today? (optional)":["आज कोई समस्या? (ज़रूरी नहीं)","आज काही अडचण? (ऐच्छिक)"],
"Send report":["रिपोर्ट भेजें","अहवाल पाठवा"],"Save report":["रिपोर्ट सेव करें","अहवाल सेव्ह करा"],"Cancel":["रद्द करें","रद्द करा"],"Detailed form":["पूरा फॉर्म","सविस्तर फॉर्म"],
"Casting":["ढलाई (कास्टिंग)","ओतकाम (कास्टिंग)"],
"Column shuttering":["कॉलम शटरिंग","कॉलम शटरिंग"],"Beam bottom & slab shuttering":["बीम बॉटम और स्लैब शटरिंग","बीम बॉटम व स्लॅब शटरिंग"],"Lift column shuttering":["लिफ्ट कॉलम शटरिंग","लिफ्ट कॉलम शटरिंग"],"De-shuttering":["शटरिंग खोलना","शटरिंग काढणे"],
"Steel cutting & bending":["स्टील कटिंग और बेंडिंग","स्टील कटिंग व बेंडिंग"],"Column steel binding":["कॉलम स्टील बांधना","कॉलम स्टील बांधणी"],"Beam steel binding":["बीम स्टील बांधना","बीम स्टील बांधणी"],"Slab steel binding":["स्लैब स्टील बांधना","स्लॅब स्टील बांधणी"],
"MEP sleeves & conduits":["MEP स्लीव और कंड्युट","MEP स्लीव्ह व कंड्युट"],"Platform making for casting":["ढलाई के लिए प्लेटफॉर्म","ओतकामासाठी प्लॅटफॉर्म"],
"Dewatering":["पानी निकालना","पाणी उपसणे"],"Curing":["क्योरिंग","क्युरिंग"],"Material shifting":["सामान शिफ्ट करना","साहित्य हलवणे"],"Housekeeping":["साफ़-सफ़ाई","साफसफाई"],"Chipping":["चिपिंग","चिपिंग"],"Tie-rod hole filling":["टाई-रॉड छेद भरना","टाय-रॉड छिद्र भरणे"],"Tower crane maintenance":["टावर क्रेन मेंटेनेंस","टॉवर क्रेन देखभाल"],"Retaining wall work":["रिटेनिंग वॉल का काम","रिटेनिंग वॉलचे काम"],
"Enter the number of workers or tick at least one piece of work.":["मज़दूरों की संख्या भरें या कम से कम एक काम टिक करें।","कामगारांची संख्या भरा किंवा किमान एक काम टिक करा."],
"Sending…":["भेज रहे हैं…","पाठवत आहे…"],"Today's report sent":["आज की रिपोर्ट भेज दी","आजचा अहवाल पाठवला"],
"Was this slab cast today?":["क्या आज यह स्लैब ढला?","आज हा स्लॅब ओतला का?"],
"Slab cast":["स्लैब ढल गया","स्लॅब ओतला"],"Date the slab was cast":["स्लैब ढलने की तारीख","स्लॅब ओतल्याची तारीख"],"Date this stage was reached":["यह स्टेज किस तारीख को पहुंचा","हा टप्पा कोणत्या तारखेला आला"],"When did work on this slab start?":["इस स्लैब का काम कब शुरू हुआ?","या स्लॅबचे काम कधी सुरू झाले?"],"Save":["सेव करें","सेव्ह करा"],
"Simple view":["आसान स्क्रीन","सोपी स्क्रीन"],
};
const L=k=>{if(LANG==="en")return k;const t=TR[k];return t?(LANG==="hi"?t[0]:t[1]):k;};
const langSwitch=()=>`<div class="langsw" role="group" aria-label="Language">${LANGS.map(([k,n])=>`<button type="button" data-lang-set="${k}" aria-pressed="${LANG===k}">${n}</button>`).join("")}</div>`;

/* ================= helpers ================= */
const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const DAY=864e5, MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"], WD=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const d2n=iso=>iso?Math.round(Date.parse(iso+"T00:00:00Z")/DAY):null;
const n2d=n=>new Date(n*DAY).toISOString().slice(0,10);
const todayIso=()=>{const t=new Date();return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,"0")}-${String(t.getDate()).padStart(2,"0")}`};
const fmt=iso=>{if(!iso)return"—";const[y,m,d]=iso.split("-");return `${d} ${MON[+m-1]} ${y}`};
const fmtS=iso=>{if(!iso)return"—";const[,m,d]=iso.split("-");return `${+d} ${MON[+m-1]}`};
const fmtN=n=>n==null?"—":fmt(n2d(n));
const wd=iso=>WD[new Date(iso+"T00:00:00Z").getUTCDay()];
const ago=ts=>{if(!ts)return"";const s=(Date.now()-Date.parse(ts))/1000;if(!isFinite(s))return"";if(s<90)return"just now";if(s<3600)return Math.round(s/60)+" min ago";if(s<86400)return Math.round(s/3600)+" h ago";const d=Math.round(s/86400);return d<30?d+(d===1?" day ago":" days ago"):fmt(ts.slice(0,10))};
const plural=(n,w)=>`${n} ${w}${n===1?"":"s"}`;
const uid=()=>Math.random().toString(36).slice(2,10)+Date.now().toString(36).slice(-4);
const fmtQty=n=>(Math.round(n*100)/100).toLocaleString("en-IN");

/* ================= state ================= */
const S={pours:{},towers:[],progress:{},hind:[],dpr:{},dprExtra:{},mats:{},works:{},worksPending:{},worksTimer:{},
  canWrite:null,canEdit:false,me:null,user:null,db:null,
  view:"overview",tab:null,filter:"all",dprDate:null,worksTab:null,
  loaded:{t:false,p:false}};
const tcol=k=>{const i=S.towers.findIndex(t=>t.key===k);return ["var(--t1)","var(--t2)","var(--t3)"][i]||"var(--muted)"};
const tname=k=>k==="sale"?"Sale building (A + B)":k==="site"?"Site-wide":((S.towers.find(t=>t.key===k)||{}).name||k);
const TAGS=()=>[...S.towers.map(t=>[t.key,t.name]),["sale","Sale building (A + B)"],["site","Site-wide"]];
const canW=()=>S.canWrite!==false;

/* ================= schedule maths ================= */
function stageIdx(p){if(!p)return -1;if(p.status==="cast")return STAGES.length-1;const i=STAGES.findIndex(s=>s.k===p.stage);return p.status==="progress"?Math.max(i,0):-1;}
function stageName(p){const i=stageIdx(p);return i<0?"Not started":STAGES[i].n;}
function compute(t){
  const T=d2n(todayIso());
  let cursor=null;
  const rows=[...t.slabs].sort((a,b)=>a.seq-b.seq).map(s=>{
    const p=S.progress[s.id]||{};
    const status=p.status||"pending";
    const hol=+p.holidays||0, days=s.days||0;
    const ps=d2n(s.planStart), pe=d2n(s.planEnd);
    let fs,fe;
    if(status==="cast"){fe=d2n(p.actualEnd)??pe;fs=d2n(p.actualStart)??ps??fe;}
    else if(status==="progress"){fs=d2n(p.actualStart)??(cursor!=null?cursor+1:ps)??T;fe=Math.max(fs+days+hol,T);}
    else{fs=Math.max(cursor!=null?cursor+1:(ps??T),T);fe=fs+days+hol;}
    cursor=fe;
    const variance=pe!=null?fe-pe:0;
    let flag="ok";
    if(status==="cast")flag=variance>0?"late":"ok";
    else if(status==="progress")flag=T>pe?"overdue":(variance>0?"behind":"ok");
    else flag=(ps!=null&&T>ps)?"latestart":(variance>0?"behind":"ok");
    return {...s,p,status,hol,fs,fe,ps,pe,variance,flag};
  });
  const cast=rows.filter(r=>r.status==="cast").length;
  const cur=rows.find(r=>r.status!=="cast")||null;
  const last=rows[rows.length-1];
  const planDone=rows.filter(r=>r.pe!=null&&r.pe<=T).length;
  const lastUpd=rows.map(r=>r.p.updatedAt).filter(Boolean).sort().pop()||null;
  let phase;
  if(rows[0].status!=="cast")phase="Substructure · excavation, raft & plinth";
  else if(cur&&!cur.name.startsWith("OHT"))phase=`Superstructure · ${cur.name}`;
  else if(cur)phase="Superstructure · OHT / LMR";
  else phase="Structure complete · finishing";
  return {t,rows,cast,cur,last,delay:last.fe-last.pe,planDone,lastUpd,T,phase};
}
function statusPill(r){
  if(r.status==="cast")return r.variance>0?`<span class="pill castlate">Cast · ${r.variance}d late</span>`:`<span class="pill cast">Cast</span>`;
  if(r.status==="progress")return `<span class="pill ${r.flag==="overdue"?"late":"prog"}">${r.flag==="overdue"?"Overdue · ":""}${esc(stageName(r.p))}</span>`;
  if(r.flag==="latestart")return `<span class="pill late">Start not recorded</span>`;
  return `<span class="pill sched">Scheduled</span>`;
}
function delayChip(d){
  if(d<=0)return `<span class="delay ok">${d<0?`${-d} days ahead`:"On schedule"}</span>`;
  return `<span class="delay ${d>15?"bad":"warn"}">${plural(d,"day")} behind</span>`;
}
function stepper(p){
  const i=stageIdx(p);
  return `<div class="stepper" aria-hidden="true">${STAGES.map((s,j)=>`<span class="${j<i||(j===i&&s.k==="cast")?"done":j===i?"now":""}"></span>`).join("")}</div>
  <div class="steplbl"><span>Stage <b>${esc(stageName(p))}</b></span><span>${i>=0?`${Math.min(i+1,STAGES.length)} of ${STAGES.length}`:""}</span></div>`;
}

/* ================= DPR helpers ================= */
function getDpr(date){return S.dpr[date]||S.dprExtra[date]||null;}

/* ================= drawings ================= */
function elevation(c){
  const n=c.rows.length, W=96, fh=Math.max(5,Math.min(8,340/n)), gap=1.2, bw=58, x0=18, H=n*fh+16;
  const y=i=>H-8-(i+1)*fh;
  let g="";
  c.rows.forEach((r,i)=>{
    let fill="var(--surface)",stroke="var(--line-strong)",dash="";
    if(r.status==="cast"){fill=r.variance>0?"var(--late)":tcol(c.t.key);stroke="none";}
    else if(r.status==="progress"){fill="var(--prog-fill)";stroke="none";}
    else if(r.flag==="latestart"){stroke="var(--late)";dash=' stroke-dasharray="3 2"';}
    const top=r.name.startsWith("OHT")?bw*.45:bw;
    g+=`<rect x="${x0+(bw-top)/2}" y="${y(i)+gap/2}" width="${top}" height="${fh-gap}" rx="1" fill="${fill}" stroke="${stroke}" stroke-width="1"${dash}><title>${esc(r.name)} — ${r.status==="cast"?"cast "+fmtN(r.fe):r.status==="progress"?stageName(r.p):"planned "+fmtN(r.pe)}</title></rect>`;
    if(i%10===0&&i>0)g+=`<text x="${x0-4}" y="${y(i)+fh-1}" text-anchor="end" font-size="8" font-family="Schibsted Grotesk,sans-serif" fill="var(--faint)">${i}</text>`;
  });
  g+=`<line x1="2" x2="${W}" y1="${H-8}" y2="${H-8}" stroke="var(--ink)" stroke-width="1.5"/>`;
  if(c.planDone>0){const py=y(c.planDone-1);
    g+=`<line x1="${x0-3}" x2="${x0+bw+4}" y1="${py}" y2="${py}" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="4 3"/><text x="${x0+bw+5}" y="${py+3}" font-size="8" font-family="Schibsted Grotesk,sans-serif" fill="var(--accent)">plan</text>`;}
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.t.name)}: ${c.cast} of ${n} slabs cast">${g}</svg>`;
}
function curve(cs){
  const W=1000,H=300,L=44,R=16,Tp=14,B=34;
  const all=cs.flatMap(c=>c.rows.flatMap(r=>[r.pe,r.fe,r.ps].filter(v=>v!=null)));
  const x0=Math.min(...all)-10, x1=Math.max(...all)+10;
  const yMax=Math.ceil(Math.max(...cs.map(c=>c.rows.length))/12)*12;
  const X=n=>L+(n-x0)/(x1-x0)*(W-L-R), Y=v=>H-B-v/yMax*(H-B-Tp);
  let g="";
  for(let v=0;v<=yMax;v+=12)g+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L-8}" y="${Y(v)+4}" text-anchor="end">${v}</text>`;
  const d0=new Date(x0*DAY);let yy=d0.getUTCFullYear(),mm=d0.getUTCMonth()<6?6:12;if(mm===12){yy++;mm=0;}
  for(;;){const n=Math.round(Date.UTC(yy,mm,1)/DAY);if(n>x1)break;
    g+=`<line x1="${X(n)}" x2="${X(n)}" y1="${Tp}" y2="${H-B}" stroke="var(--line)" stroke-dasharray="2 4"/><text x="${X(n)}" y="${H-B+18}" text-anchor="middle">${MON[mm]} ${String(yy).slice(2)}</text>`;
    mm+=6;if(mm>=12){mm-=12;yy++;}}
  const step=pts=>{let d="",prev=0;pts.forEach(([x,v],i)=>{d+=(i?`L${X(x)},${Y(prev)}`:`M${X(x)},${Y(0)}`)+`L${X(x)},${Y(v)}`;prev=v;});return d;};
  cs.forEach(c=>{
    const col=tcol(c.t.key);
    g+=`<path d="${step(c.rows.filter(r=>r.pe!=null).map((r,i)=>[r.pe,i+1]))}" fill="none" stroke="${col}" stroke-width="1.5" stroke-opacity=".45" stroke-dasharray="5 4"/>`;
    const actual=c.rows.filter(r=>r.status==="cast").map((r,i)=>[r.fe,i+1]);
    const fc=c.rows.map((r,i)=>[r.fe,i+1]).slice(actual.length);
    if(actual.length)g+=`<path d="${step(actual)}" fill="none" stroke="${col}" stroke-width="2.75"/>`;
    if(fc.length){const sv=actual.length,sx=Math.max(actual.length?actual[sv-1][0]:c.T,c.T);let d=`M${X(sx)},${Y(sv)}`,prev=sv;fc.forEach(([x,v])=>{d+=`L${X(x)},${Y(prev)}L${X(x)},${Y(v)}`;prev=v;});
      g+=`<path d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-dasharray="1.5 3" stroke-linecap="round"/>`;}
    g+=`<circle cx="${X(c.last.fe)}" cy="${Y(c.rows.length)}" r="4" fill="${col}"/>`;
  });
  const tx=X(cs[0].T);
  g+=`<line x1="${tx}" x2="${tx}" y1="${Tp}" y2="${H-B}" stroke="var(--ink)" stroke-width="1.25"/><text x="${tx+5}" y="${Tp+10}" style="fill:var(--ink)">Today</text><line x1="${L}" x2="${W-R}" y1="${H-B}" y2="${H-B}" stroke="var(--line-strong)"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative slabs cast, planned versus actual and forecast">${g}</svg>`;
}
function manpowerChart(sel){
  const T=d2n(todayIso()),N=30,W=1000,H=200,L=40,R=10,Tp=12,B=30;
  const days=[...Array(N)].map((_,i)=>n2d(T-N+1+i));
  const vals=days.map(d=>{const r=getDpr(d);return r?+r.total||0:null});
  const mx=Math.max(50,...vals.filter(v=>v!=null));const yMax=Math.ceil(mx/50)*50;
  const bw=(W-L-R)/N, Y=v=>H-B-v/yMax*(H-B-Tp);
  let g="";
  for(let v=0;v<=yMax;v+=yMax/4)g+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L-6}" y="${Y(v)+4}" text-anchor="end">${v}</text>`;
  days.forEach((d,i)=>{const x=L+i*bw,v=vals[i],on=d===S.dprDate;
    if(v!=null)g+=`<rect data-day="${d}" x="${x+bw*.15}" y="${Y(v)}" width="${bw*.7}" height="${Math.max(1,H-B-Y(v))}" rx="2" fill="${on?"var(--prog-fill)":"var(--accent)"}" style="cursor:pointer"><title>${fmt(d)}: ${v} workers</title></rect>`;
    else g+=`<rect data-day="${d}" x="${x+bw*.15}" y="${H-B-3}" width="${bw*.7}" height="3" fill="var(--late)" opacity=".5" style="cursor:pointer"><title>${fmt(d)}: no DPR</title></rect>`;
    if((N-1-i)%5===0)g+=`<text x="${x+bw/2}" y="${H-B+18}" text-anchor="middle">${fmtS(d)}</text>`;});
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Manpower on site, last 30 days">${g}</svg>`;
}

/* ================= views ================= */
function render(){
  if(!(S.loaded.t&&S.loaded.p))return;
  const app=$("#app");
  if(!S.towers.length){app.innerHTML=`<div class="notice">No schedule has been loaded yet.</div>`;return;}
  const cs=S.towers.map(compute);
  if(!S.tab||(S.tab!=="all"&&!cs.find(c=>c.t.key===S.tab)))S.tab=cs[0].t.key;
  if(!S.worksTab||!cs.find(c=>c.t.key===S.worksTab))S.worksTab=cs[0].t.key;
  if(!S.dprDate)S.dprDate=todayIso();
  const t0=S.towers[0];
  $("#meta").innerHTML=`<span>Client <b>${esc(t0.client)}</b></span><span>Contractor <b>${esc(t0.contractor)}</b></span><span>Baseline <b>${fmt(t0.baselineDate)}</b></span><span>Today <b>${wd(todayIso())} ${fmt(todayIso())}</b></span><span>Buildings <b>${S.towers.map(t=>esc(t.name)).join(", ")}</b></span>`;
  if(!navViews().some(v=>v[0]===S.view))S.view=homeView();
  const simple=S.view==="today";
  $("#meta").hidden=simple;$(".conds").hidden=simple;
  $("#nav").innerHTML=navViews().map(([k,l])=>`<a href="#${k}" data-view="${k}" ${S.view===k?'aria-current="page"':""}>${icon(k)}${l}</a>`).join("");
  $("#dprBtn").innerHTML=`${icon("dpr")}${getDpr(todayIso())?"Today's DPR":"Submit DPR"}`;
  $("#dprBtn").hidden=!canW()||simple;
  const fn={today:vToday,deliveries:vDeliveries,overview:vOverview,stacks:vStacks,reports:vReports,dpr:vDpr,slabs:vSlabs,works:vWorks,materials:vMaterials,pours:vPours,issues:vIssues}[S.view]||vOverview;
  app.innerHTML=`<div class="view">${fn(cs)}</div>`;
  if(S.view==="issues"||S.view==="overview")renderFeed();
  if(simple)renderTodayName();
}

const IC={
  stacks:'<rect x="6" y="3" width="12" height="18" rx="1"/><path d="M6 7h12M6 11h12M6 15h12M3 21h18"/>',
  simple:'<path d="M4 12h16M12 4v16"/>',
  overview:'<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  dpr:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.8h6V4M9 10h6M9 14h6M9 18h3"/>',
  slabs:'<path d="M12 3 2 8l10 5 10-5-10-5z"/><path d="M2 13l10 5 10-5M2 17.5l10 5 10-5"/>',
  works:'<path d="M4 21V5l8-3v19M12 21V9l8 3v9M2 21h20M7 8h2M7 12h2M7 16h2M15 14h2M15 18h2"/>',
  materials:'<path d="M2 6h12v10H2zM14 9h4l3.5 3.5V16H14"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  issues:'<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.3v.2"/>',
  users:'<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.2c2.6.3 4.5 2.6 4.5 5.8"/>',
  box:'<path d="M12 2 3 7v10l9 5 9-5V7l-9-5z"/><path d="M3 7l9 5 9-5M12 12v10"/>',
  steel:'<path d="M4 20 20 4M9 20 20 9M4 15 15 4"/>',
  mixer:'<path d="M3 17h13M5 17V9h6l3 4v4"/><circle cx="7" cy="18.5" r="1.6"/><circle cx="14" cy="18.5" r="1.6"/><path d="M15 12l5-5 1.5 1.5-5 5"/>',
  check:'<path d="M20 6 9 17l-5-5"/>',
  reports:'<path d="M4 20V11M10 20V5M16 20v-6M2 20h20"/>'
};
IC.pours=IC.mixer;IC.cube='<path d="M12 2 3 7v10l9 5 9-5V7l-9-5z"/><path d="M3 7l9 5 9-5M12 12v10"/>';
IC.deliveries=IC.deliveries||IC.materials||"";
const icon=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]||""}</svg>`;
function ring(done,total,col){const r=26,C=2*Math.PI*r,p=total?done/total:0;
  return `<svg class="ring" width="68" height="68" viewBox="0 0 68 68" aria-hidden="true"><circle cx="34" cy="34" r="${r}" fill="none" stroke="#EEF0EC" stroke-width="8"/>${p>0?`<circle cx="34" cy="34" r="${r}" fill="none" stroke="${col}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${Math.max(C*p,1).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 34 34)"/>`:""}<text x="34" y="39" text-anchor="middle" font-size="15" font-weight="800" fill="#140C59">${Math.round(p*100)}%</text></svg>`;}
/* ---- Buildings: each building floor by floor, and a timeline (Rafi Sir, 1 Dec 2026) ---- */
function stackSvg(c){
  const n=c.rows.length, fh=n>40?9:11, bw=110, bx=78, W=bx+bw+150, base=n*fh+14, H=base+10;
  let g="";
  c.rows.forEach((r,i)=>{
    const y=base-(i+1)*fh, top=r.name.startsWith("OHT")?bw*.5:bw;
    let fill="var(--surface)",stroke="var(--line-strong)",sw=1,dash="";
    if(r.status==="cast"){fill=tcol(c.t.key);stroke="none";}
    else if(r.status==="progress"){fill="var(--prog-fill)";stroke="none";}
    else if(r.flag==="latestart"){stroke="var(--late)";sw=1.6;dash=' stroke-dasharray="3 2"';}
    const tip=`${c.t.name} · ${r.name}: ${r.status==="cast"?"cast "+fmtN(r.fe):r.status==="progress"?stageName(r.p)+", cast forecast "+fmtN(r.fe):"plan cast "+fmt(r.planEnd)+(r.flag==="latestart"?" · should have started "+fmt(r.planStart):"")}`;
    g+=`<g class="stk-f" data-stk="${r.id}" tabindex="0" role="button" aria-label="${esc(tip)}"><rect x="${bx+(bw-top)/2}" y="${y+.7}" width="${top}" height="${fh-1.4}" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dash}><title>${esc(tip)}</title></rect>${/Refuge/i.test(r.name)?`<rect x="${bx+(bw-top)/2}" y="${y+fh/2-.5}" width="${top}" height="1" fill="var(--faint)" opacity=".6"/>`:""}</g>`;
    if(i%5===0||i===n-1||r===c.cur)g+=`<text x="${bx+bw+8}" y="${y+fh-2}" font-size="10" fill="${r===c.cur?"var(--text)":"var(--muted)"}" font-weight="${r===c.cur?700:400}">${esc(r.name.replace(/ Slab| \((A|B)-Wing\)| \(Refuge\)/g,""))} · ${(d=>`${r.status==="cast"?"cast ":""}${MON[+d.slice(5,7)-1]} ${d.slice(2,4)}`)(r.status==="cast"?n2d(r.fe):(r.planEnd||n2d(r.fe)))}${r===c.cur?" ◀ now":""}</text>`;
  });
  if(c.planDone>0){const py=base-c.planDone*fh;g+=`<line x1="${bx-16}" x2="${bx+bw+4}" y1="${py}" y2="${py}" stroke="var(--late)" stroke-width="1.5" stroke-dasharray="5 3"/><text x="${bx-18}" y="${py+3}" font-size="10" text-anchor="end" fill="var(--late)" font-weight="700">plan today</text>`;}
  g+=`<line x1="6" x2="${bx+bw+20}" y1="${base}" y2="${base}" stroke="var(--text)" stroke-width="2.2"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="stk-svg" role="img" aria-label="${esc(c.t.name)}: ${c.cast} of ${n} slabs cast">${g}</svg>`;
}
function ganttSvg(cs){
  const firsts=cs.map(c=>c.rows.map(r=>r.ps??r.fs).filter(x=>x!=null)).flat(), lasts=cs.map(c=>Math.max(c.last.fe,c.last.pe||0));
  const T=d2n(todayIso()), a0=Math.min(T-30,...firsts), b0=Math.max(...lasts)+20;
  const W=1000,L=118,R=W-14,rowH=58,top=34,H=top+cs.length*rowH+30, X=n=>L+(n-a0)/(b0-a0)*(R-L);
  let g="";
  const sd=new Date(a0*DAY);let y=sd.getUTCFullYear(),m=sd.getUTCMonth()+1;
  for(;;m++){if(m>11){m=0;y++;}const n=Math.round(Date.UTC(y,m,1)/DAY);if(n>b0)break;const x=X(n);
    g+=`<line x1="${x}" x2="${x}" y1="${top-8}" y2="${H-24}" stroke="var(--line-soft)" stroke-width="${m===0?1.4:.7}"/>`;
    if(m===0||m===6)g+=`<text x="${x+3}" y="${top-14}" font-size="11" fill="var(--muted)">${MON[m]} ${y}</text>`;}
  cs.forEach((c,i)=>{const y0=top+i*rowH, col=tcol(c.t.key), f=Math.min(...c.rows.map(r=>r.ps??r.fs).filter(x=>x!=null));
    const castEnd=c.rows.filter(r=>r.status==="cast").map(r=>r.fe).sort((p,q)=>q-p)[0];
    g+=`<text x="8" y="${y0+15}" font-size="13" font-weight="700" fill="var(--text)">${esc(c.t.name)}</text><text x="8" y="${y0+30}" font-size="10.5" fill="var(--muted)">${c.cast}/${c.rows.length} cast</text>`;
    g+=`<rect x="${X(f)}" y="${y0+2}" width="${Math.max(2,X(c.last.pe||c.last.fe)-X(f))}" height="12" rx="3" fill="var(--sunk)" stroke="var(--line-strong)"><title>Plan: ${fmtN(f)} to ${fmt(c.last.planEnd)}</title></rect>`;
    if(castEnd)g+=`<rect x="${X(f)}" y="${y0+2}" width="${Math.max(3,X(castEnd)-X(f))}" height="12" rx="3" fill="${col}"/>`;
    g+=`<rect x="${X(Math.max(T,f))}" y="${y0+17}" width="${Math.max(2,X(c.last.fe)-X(Math.max(T,f)))}" height="5" rx="2" fill="${c.last.fe>(c.last.pe||0)?"var(--late)":"var(--ok)"}" opacity=".75"><title>Forecast finish ${fmtN(c.last.fe)}</title></rect>`;
    const marks=[[/^10th/,"10th"],[/Aluform/i,"Aluform"],[/Terrace/,"Terrace"],[/^OHT/,"OHT"]];const seen=new Set();
    for(const r of c.rows){for(const [re,lb] of marks){if(seen.has(lb))continue;if(re.test(r.name)||(lb==="Aluform"&&re.test(r.remark||""))){seen.add(lb);if(r.pe==null)continue;const x=X(r.pe);
      g+=`<line x1="${x}" x2="${x}" y1="${y0}" y2="${y0+16}" stroke="var(--text)" stroke-width="1.2"/><text x="${x}" y="${y0+34}" font-size="9.5" text-anchor="middle" fill="var(--muted)">${lb} ${MON[+r.planEnd.slice(5,7)-1]} ${r.planEnd.slice(2,4)}</text>`;}}}
  });
  const tx=X(T);g+=`<line x1="${tx}" x2="${tx}" y1="${top-8}" y2="${H-22}" stroke="var(--late)" stroke-width="1.8"/><text x="${tx+4}" y="${H-10}" font-size="11" font-weight="700" fill="var(--late)">Today</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="gantt" role="img" aria-label="Timeline of all buildings">${g}</svg>`;
}
function vStacks(cs){
  return `<section class="panel"><div class="panel-head"><div><h3>Buildings</h3><p>Each building floor by floor. The red dashed line is where the plan says it should be today. ${canW()?"Tap a floor to update it.":"Tap a floor for its dates."}</p></div></div>
    <div class="stk-legend"><span><i style="background:var(--t1)"></i>Cast</span><span><i style="background:var(--prog-fill)"></i>Work going on</span><span><i style="background:var(--surface);outline:1.6px dashed var(--late)"></i>Should have started</span><span><i style="background:var(--surface);outline:1px solid var(--line-strong)"></i>Planned</span></div>
    <div class="stk-row">${cs.map(c=>`<div class="stk-b">${stackSvg(c)}<div class="stk-cap"><b>${esc(c.t.name)}</b><span>${c.cast} of ${c.rows.length} cast · ${c.cur?"now "+esc(c.cur.name)+" ("+esc(c.cur.status==="pending"?"not started":stageName(c.cur.p))+")":"structure complete"}</span><span>Finish ${fmtN(c.last.fe)} · plan ${fmt(c.last.planEnd)} ${delayChip(c.delay)}</span></div></div>`).join("")}</div>
    <p class="hint" id="stkInfo" aria-live="polite" style="margin:0"></p></section>
  <section class="panel"><div class="panel-head"><div><h3>Timeline</h3><p>Grey is the plan, the solid colour is what is cast, the thin line is the forecast from today (green on time, red late).</p></div></div>
    <div class="tablewrap">${ganttSvg(cs)}</div></section>`;
}
function vOverview(cs){
  const today=todayIso(), dt=getDpr(today);
  const lastDpr=Object.keys(S.dpr).sort().pop();
  const openH=S.hind.filter(h=>h.status!=="resolved");
  const totalCast=cs.reduce((a,c)=>a+c.cast,0), totalSlabs=cs.reduce((a,c)=>a+c.rows.length,0);
  const {st:mst}=matStats();
  const kpis=`<section class="kpis">
    <div class="kpi ${dt?"":"alert"}" style="--tone:var(--t1);--tint:#E3ECF5"><span class="ic">${icon("users")}</span><span class="eyebrow">Manpower today</span><span class="v">${dt?`${dt.total||0}<small> nos</small>`:"No DPR"}</span><span class="s">${dt?`${(dt.work||[]).length} activities · ${esc(dt.weather||"")}`:lastDpr?`Last report ${fmt(lastDpr)}`:"Waiting for today's report"}</span></div>
    <div class="kpi" style="--tone:var(--ink);--tint:#E8E7F3"><span class="ic">${icon("slabs")}</span><span class="eyebrow">Slabs cast</span><span class="v">${totalCast}<small> / ${totalSlabs}</small></span><span class="s">Across A-Wing, B-Wing and Rehab</span></div>
    <div class="kpi ${openH.length?"alert":""}" style="--tone:var(--ok);--tint:var(--ok-soft)"><span class="ic">${icon("issues")}</span><span class="eyebrow">Open hindrances</span><span class="v">${openH.length}</span><span class="s">${openH.length?esc(openH[0].category):"Nothing blocking work"}</span></div>
    <div class="kpi" style="--tone:var(--t2);--tint:#EEE8F4"><span class="ic">${icon("steel")}</span><span class="eyebrow">Steel on site</span><span class="v">${fmtQty(mst.steel.inAll-mst.steel.usedAll)}<small> MT</small></span><span class="s">${fmtQty(mst.steel.usedAll)} MT used to date</span></div>
    <div class="kpi" style="--tone:var(--t3);--tint:#DFF3F5"><span class="ic">${icon("mixer")}</span><span class="eyebrow">RMC poured</span><span class="v">${fmtQty(mst.rmc.usedAll)}<small> m³</small></span><span class="s">${fmtQty(mst.rmc.inAll)} m³ received to date</span></div>
  </section>`;
  if(!PO.data&&!PO.busy&&!PO.off)poLoad().catch(()=>{});
  const pcan=(PO.data&&PO.data.can)||{},exp=poExpected(),cdue=cubesDue();
  const quick=canW()?`<section class="quick">
    <button class="qa main" data-dpr="today"><span class="ic">${icon("dpr")}</span><span class="qt"><b>${dt?"Edit today's DPR":"Submit today's DPR"}</b><span class="qs">Labour, work done and issues</span></span></button>
    ${pcan.request?`<button class="qa" data-preq="1" style="--tone:var(--t1);--tint:#E3ECF5"><span class="ic">${icon("box")}</span><span class="qt"><b>Request material</b><span class="qs">Goes to Sameer for approval</span></span></button>`:""}
    <button class="qa" data-prec="1" style="--tone:var(--t2);--tint:#EEE8F4"><span class="ic">${icon("materials")}</span><span class="qt"><b>Material came in</b><span class="qs">${exp.length?`${exp.length} deliver${exp.length===1?"y":"ies"} expected · photo of challan`:"Photo of the challan"}</span></span></button>
    <button class="qa" data-newpour="1" style="--tone:var(--t3);--tint:#DFF3F5"><span class="ic">${icon("mixer")}</span><span class="qt"><b>Record a pour</b><span class="qs">${cdue.length?`${cdue.length} cube test${cdue.length===1?"":"s"} due`:"Grade, m³ and cube samples"}</span></span></button>
    <button class="qa" data-newh="1" style="--tone:var(--late);--tint:var(--late-soft)"><span class="ic">${icon("issues")}</span><span class="qt"><b>Log hindrance</b><span class="qs">With a photo</span></span></button>
    <button class="qa" data-newmat="used" style="--tone:var(--t3);--tint:#DFF3F5"><span class="ic">${icon("box")}</span><span class="qt"><b>Material used</b><span class="qs">Steel issued, RMC poured</span></span></button>
  </section>
  ${cdue.length?`<section class="panel"><div class="panel-head"><h3>Cube tests due</h3></div><ul class="dlist">${cdue.map(({p,k,c})=>`<li><button type="button" data-cube="${esc(p.id)}:${k}"><span><b>${k==="d7"?"7-day":"28-day"} test · ${esc(p.grade)}</b><small>${esc(slabLabel(p.tower,p.slab))} · poured ${fmtS(p.date)} · ${c.late?"was due "+fmtS(c.due):"due today"}</small></span><em>Enter result</em></button></li>`).join("")}</ul></section>`:""}
  ${exp.length?`<section class="panel"><div class="panel-head"><h3>Deliveries expected</h3></div><ul class="dlist">${exp.map(o=>`<li><button type="button" data-prcv="${esc(o.id)}"><span><b>${esc(o.material)} ${esc(o.spec)}</b><small>${esc(o.no)} · ${fmtQty(o.order.qty)} ${esc(o.unit)} from ${esc(o.order.vendor||"vendor")}</small></span><em>It came</em></button></li>`).join("")}</ul></section>`:""}`:"";
  const cards=cs.map(c=>{
    const cur=c.cur, oh=openH.filter(h=>h.tower===c.t.key).length, col=tcol(c.t.key);
    const work=dt?(dt.work||[]).filter(w=>w.tag===c.t.key||(w.tag==="sale"&&c.t.building==="Sale Tower")):[];
    return `<article class="tower" style="--wc:${col}">
      <div class="tower-head"><div><h2>${esc(c.t.name)}</h2><div class="sub2">${c.t.building&&c.t.building!==c.t.name?esc(c.t.building)+" · ":""}${c.rows.length} slabs incl. OHT/LMR</div></div>${delayChip(c.delay)}</div>
      <div class="tower-body">
        <div class="elev">${elevation(c)}</div>
        <div class="tstats">
          <div class="ringrow">${ring(c.cast,c.rows.length,col)}<div><div class="phase">${esc(c.phase)}</div><div class="big">${c.cast}<small> of ${c.rows.length} cast</small></div></div></div>
          <dl class="kv">
            <dt>Plan by today</dt><dd>${c.planDone} cast</dd>
            <dt>Completion</dt><dd>${fmtN(c.last.fe)} <span class="muted" style="font-size:12.5px;font-weight:500">plan ${fmtN(c.last.pe)}</span></dd>
            <dt>Hindrances</dt><dd>${oh?`<span style="color:var(--late)">${oh} open</span>`:"None open"}</dd>
            <dt>Last update</dt><dd>${c.lastUpd?ago(c.lastUpd):"<span class='muted' style='font-weight:500'>No site update yet</span>"}</dd>
          </dl>
          ${cur?`<div class="cur">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:space-between"><span class="name">${esc(cur.name)}</span>${statusPill(cur)}</div>
            ${stepper(cur.p)}
            <dl class="kv" style="font-size:13px">
              <dt>Start</dt><dd>${cur.p.actualStart?fmt(cur.p.actualStart):`<span style="color:${cur.flag==="latestart"?"var(--late)":"var(--muted)"};font-weight:500">Not recorded</span>`} <span class="muted" style="font-weight:500">· plan ${fmt(cur.planStart)}</span></dd>
              <dt>End</dt><dd>${fmtN(cur.fe)} <span class="muted" style="font-weight:500">forecast · plan ${fmt(cur.planEnd)}</span></dd>
            </dl>
            ${canW()?`<div><button class="btn primary small" data-edit="${cur.id}">${icon("check")}Update dates &amp; stage</button></div>`:""}
          </div>`:""}
        </div>
      </div>
      ${c.t.baselineNote?`<div class="tw-note">${esc(c.t.baselineNote)}</div>`:""}
      ${work.length?`<div class="today-work"><span class="eyebrow">Work today (from DPR)</span><ul>${work.slice(0,5).map(w=>`<li>${esc(w.text)}</li>`).join("")}${work.length>5?`<li class="muted">and ${work.length-5} more</li>`:""}</ul></div>`:""}
    </article>`;}).join("");
  const look=cs.flatMap(c=>c.rows.filter(r=>r.status!=="cast"&&r.fs<=c.T+21).map(r=>({c,r}))).sort((a,b)=>a.r.fe-b.r.fe);
  const lookRows=look.map(({c,r})=>`<tr ${canW()?`class="click" data-edit="${r.id}"`:""}><td><span class="swatch" style="background:${tcol(c.t.key)}"></span>${esc(c.t.name)}</td><td><b>${esc(r.name)}</b></td><td>${statusPill(r)}</td><td>${fmtN(r.fe)}</td><td class="muted">${fmtN(r.pe)}</td></tr>`).join("")||`<tr><td colspan="5" class="empty">Nothing due in the next 3 weeks.</td></tr>`;
  return `${quick}${kpis}<section class="towers" aria-label="Buildings">${cards}</section>
    <section class="panel">
      <div class="panel-head"><div><h3>Slabs cast over time</h3><p>Baseline from the schedule dated ${fmt(S.towers[0].baselineDate)}. The forecast moves every later slab by the current slip.</p></div></div>
      <div class="legend">${cs.map(c=>`<span><svg width="26" height="8"><line x1="0" x2="26" y1="4" y2="4" stroke="${tcol(c.t.key)}" stroke-width="3"/></svg>${esc(c.t.name)}</span>`).join("")}
        <span><svg width="26" height="8"><line x1="0" x2="26" y1="4" y2="4" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4" stroke-opacity=".6"/></svg>Baseline</span><span><svg width="26" height="8"><line x1="0" x2="26" y1="4" y2="4" stroke="var(--muted)" stroke-width="2.75"/></svg>Actual</span><span><svg width="26" height="8"><line x1="1" x2="26" y1="4" y2="4" stroke="var(--muted)" stroke-width="2" stroke-dasharray="1.5 3" stroke-linecap="round"/></svg>Forecast</span></div>
      <div class="chart">${curve(cs)}</div>
    </section>
    <div class="two">
      <section class="panel"><div class="panel-head"><div><h3>3-week look-ahead</h3><p>Slabs in progress or due to start by ${fmtN(cs[0].T+21)}.</p></div></div>
        <div class="tablewrap"><table style="min-width:520px"><thead><tr><th>Building</th><th>Slab</th><th>Stage</th><th>Forecast cast</th><th>Plan cast</th></tr></thead><tbody>${lookRows}</tbody></table></div></section>
      <section class="panel"><div class="panel-head"><h3>Recent site activity</h3></div><ul class="feed" id="feed"></ul></section>
    </div>`;
}

function vDpr(){
  const T=d2n(todayIso());
  const strip=[...Array(14)].map((_,i)=>n2d(T-i)).map(d=>{const r=getDpr(d);
    return `<button class="day ${r?"":"miss"}" data-day="${d}" aria-pressed="${d===S.dprDate}"><span class="d">${d===todayIso()?"Today":wd(d)+" "+fmtS(d)}</span><span class="c">${r?(r.total||0)+" men":"no DPR"}</span></button>`}).join("");
  const d=getDpr(S.dprDate);
  let body;
  if(!d){
    body=`<div class="notice" style="display:grid;gap:12px;justify-items:start">
      <div><b style="color:var(--ink)">No DPR for ${wd(S.dprDate)} ${fmt(S.dprDate)}.</b> ${S.dprDate===todayIso()?"The site team submits it at the end of the day.":""}</div>
      ${canW()?`<button class="btn primary" data-dpr="${S.dprDate}">Add DPR for ${fmtS(S.dprDate)}</button>`:""}</div>`;
  }else{
    const mx=Math.max(1,...(d.labour||[]).map(l=>+l.count||0));
    const groups=TAGS().map(([k,name])=>{const items=(d.work||[]).filter(w=>w.tag===k);return items.length?`<div class="workgroup" style="--wc:${k==="sale"?"var(--ink)":k==="site"?"var(--muted)":tcol(k)}"><h4>${esc(name)}</h4><ol>${items.map(w=>`<li>${esc(w.text)}</li>`).join("")}</ol></div>`:""}).join("");
    body=`<div class="two">
      <section class="panel dpr-card">
        <div class="panel-head"><div><div class="eyebrow">${esc(d.contractor||"")}</div><h3>${wd(d.date)} ${fmt(d.date)}</h3></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">${canW()?`<button class="btn small" data-dpr="${d.date}">Edit</button>`:""}${S.canEdit?`<button class="btn small ghost" data-deldpr="${d.date}" style="color:var(--late)">Delete</button>`:""}</div></div>
        <div class="dprhero">
          <div><div class="eyebrow">Manpower</div><div class="big">${d.total||0}<small> nos</small></div></div>
          <div><div class="eyebrow">Activities</div><div class="big">${(d.work||[]).length}</div></div>
          <div><div class="eyebrow">Weather</div><div style="font-weight:700;color:var(--ink);margin-top:6px">${esc(d.weather||"—")}</div></div>
        </div>
        <div class="tradebars">${(d.labour||[]).filter(l=>+l.count>0).map(l=>`<div class="tradebar"><span>${esc(l.trade)}</span><span class="bar"><i style="width:${(+l.count/mx*100).toFixed(1)}%"></i></span><span class="n">${+l.count}</span></div>`).join("")||`<span class="muted">No labour entered.</span>`}</div>
        ${(()=>{const its=matEntries().filter(i=>i.date===d.date);return its.length?`<div class="sect"><div class="eyebrow">Materials this day</div><ul style="margin:0;padding-left:18px;font-size:14px">${its.map(i=>{const m=MATS.find(x=>x.k===i.material)||MATS[6];return `<li>${i.type==="used"?"Used":"Received"} ${fmtQty(+i.qty||0)} ${esc(i.unit||m.u)} ${esc(i.material==="other"?i.spec:m.n)} · ${esc(tname(i.tower))}</li>`}).join("")}</ul></div>`:""})()}
        <div class="submeta" id="dprBy" data-by="${esc(d.updatedBy||d.submittedBy||"")}">Submitted ${ago(d.submittedAt)}${d.updatedAt&&d.updatedAt!==d.submittedAt?` · edited ${ago(d.updatedAt)}`:""}</div>
      </section>
      <section class="panel" style="gap:12px"><h3>Work done</h3>${groups||`<span class="muted">No work entered.</span>`}
        ${d.issues?`<div class="sect"><div class="eyebrow">Issues / hindrances</div><p class="textblock">${esc(d.issues)}</p></div>`:""}
        ${d.safety?`<div class="sect"><div class="eyebrow">Safety</div><p class="textblock">${esc(d.safety)}</p></div>`:""}
        ${d.tomorrow?`<div class="sect"><div class="eyebrow">Plan for tomorrow</div><p class="textblock">${esc(d.tomorrow)}</p></div>`:""}
      </section></div>`;
  }
  const rep=Object.keys(S.dpr).filter(k=>d2n(k)>T-30);
  const avg=rep.length?Math.round(rep.reduce((a,k)=>a+(+S.dpr[k].total||0),0)/rep.length):0;
  return `<section class="panel">
      <div class="panel-head"><div><h3>Daily progress reports</h3><p>The site head submits one report each day. Management sees it here as soon as it is saved.</p></div>
        <div style="display:flex;gap:8px;align-items:center"><label class="hint" for="dprPick">Go to date</label><input type="date" id="dprPick" max="${todayIso()}" value="${S.dprDate}" style="border:1px solid var(--line-strong);border-radius:6px;padding:6px 8px;background:var(--surface)"></div></div>
      <div class="daystrip">${strip}</div>
    </section>
    ${body}
    <section class="panel">
      <div class="panel-head"><div><h3>Manpower on site, last 30 days</h3><p>${rep.length} of 30 days reported · average ${avg} workers a day. Red ticks are days with no DPR. Click a bar to open that day.</p></div></div>
      <div class="chart">${manpowerChart()}</div>
    </section>`;
}

// All wings side by side (Rafi Sir, 1 Dec 2026): one row per slab level, each building's plan, cast or forecast date and stage.
function vSlabsAll(cs,w){
  const max=Math.max(...cs.map(c=>c.rows.length?c.rows[c.rows.length-1].seq:0));
  let levels=[...Array(max+1).keys()];
  const at=(c,q)=>c.rows.find(r=>r.seq===q);
  if(S.filter==="next"){const lo=Math.min(...cs.map(c=>c.cur?c.cur.seq:max));levels=levels.filter(q=>q>=lo-1&&q<=lo+6);}
  if(S.filter==="late")levels=levels.filter(q=>cs.some(c=>{const r=at(c,q);return r&&r.variance>0&&(r.status!=="pending"||r.flag==="latestart");}));
  const cell=(c,q)=>{const r=at(c,q);if(!r)return `<td colspan="3" class="muted" style="border-left:2px solid ${tcol(c.t.key)}">—</td>`;
    const isCur=c.cur&&r.id===c.cur.id, v=r.variance;
    return `<td class="num ${w?"click":""}" ${w?`data-edit="${r.id}"`:""} style="border-left:2px solid ${tcol(c.t.key)};${isCur?"background:var(--prog-bg,#EEF4FB)":""}">${fmt(r.planEnd)}</td>
      <td class="num ${w?"click":""}" ${w?`data-edit="${r.id}"`:""} ${isCur?'style="background:var(--prog-bg,#EEF4FB)"':""}>${r.status==="cast"?fmtN(r.fe):`<span class="fc">${fmtN(r.fe)}</span>`}${v?`<span class="sub ${v>0?"var-pos":"var-neg"}">${v>0?"+":""}${v}d</span>`:""}</td>
      <td class="${w?"click":""}" ${w?`data-edit="${r.id}"`:""} ${isCur?'style="background:var(--prog-bg,#EEF4FB)"':""}>${statusPill(r)}</td>`;};
  const name=q=>{for(const c of cs){const r=at(c,q);if(r)return r.name.replace(/ \((A|B)-Wing\)/,"");}return "";};
  const trs=levels.map(q=>`<tr><td class="num" style="color:var(--faint)">${q}</td><td style="min-width:130px"><b>${esc(name(q))}</b></td>${cs.map(c=>cell(c,q)).join("")}</tr>`).join("")||`<tr><td colspan="${2+cs.length*3}" class="empty">No slabs match this filter.</td></tr>`;
  const sum=cs.map(c=>{const n=c.rows.filter(r=>r.status==="cast").length,last=c.rows[c.rows.length-1];
    return `<div class="kpi" style="--tone:${tcol(c.t.key)}"><span class="eyebrow">${esc(c.t.name)}</span><span class="v">${n}<small> / ${c.rows.length} cast</small></span><span class="s">${c.cur?`Now: ${esc(c.cur.name)} · ${esc(c.cur.status==="pending"?"not started":stageName(c.cur.p))}`:"Structure complete"}<br>Finish ${fmtN(last.fe)} (plan ${fmt(last.planEnd)})</span></div>`;}).join("");
  return `<section class="kpis">${sum}</section><div class="tablewrap" style="max-height:75vh"><table style="min-width:${260+cs.length*360}px">
      <thead><tr><th rowspan="2">#</th><th rowspan="2">Slab</th>${cs.map(c=>`<th colspan="3" style="border-left:2px solid ${tcol(c.t.key)}"><span class="swatch" style="background:${tcol(c.t.key)}"></span>${esc(c.t.name)}</th>`).join("")}</tr>
      <tr>${cs.map(c=>`<th style="border-left:2px solid ${tcol(c.t.key)}">Plan cast</th><th>Cast / forecast</th><th>Stage</th>`).join("")}</tr></thead>
      <tbody>${trs}</tbody></table></div>`;
}
function vSlabs(cs){
  const w=canW();
  if(S.tab==="all")return `<section class="panel">
    <div class="panel-head"><div><h3>Slab cycle</h3><p>All buildings side by side. Each slab moves through ${STAGES.map(s=>s.n.toLowerCase()).join(", ")}.</p></div>
      <div class="tabs" role="group" aria-label="Building"><button data-tab="all" aria-pressed="true">All wings</button>${cs.map(x=>`<button data-tab="${x.t.key}" aria-pressed="false"><span class="swatch" style="margin:0;background:${tcol(x.t.key)}"></span>${esc(x.t.name)}</button>`).join("")}</div></div>
    <div class="panel-head">
      <div class="filters">${[["all","All slabs"],["next","Current & next 5"],["late","Behind plan"]].map(([k,l])=>`<button class="chip" data-filter="${k}" aria-pressed="${S.filter===k}">${l}</button>`).join("")}</div>
      <div class="hint">${w?"Tap a slab to update its stage.":"View only."} +d / −d = days against the plan cast date.</div></div>
    ${vSlabsAll(cs,w)}</section>`;
  const c=cs.find(c=>c.t.key===S.tab);
  let rows=c.rows;
  if(S.filter==="next"){const i=c.cur?c.cur.seq:rows.length;rows=rows.filter(r=>r.seq>=i-1&&r.seq<=i+5);}
  if(S.filter==="late")rows=rows.filter(r=>r.variance>0&&(r.status!=="pending"||r.flag==="latestart"));
  const trs=rows.map(r=>{
    const isCur=c.cur&&r.id===c.cur.id, v=r.variance;
    const vtxt=v>0?`<span class="var-pos">+${v}</span>`:v<0?`<span class="var-neg">${v}</span>`:"0";
    const ck=r.p.checklist?CHECKS.filter(x=>r.p.checklist[x.k]).length:0;
    return `<tr class="${isCur?"row-cur":""} ${w?"click":""}" ${w?`data-edit="${r.id}" tabindex="0"`:""}>
      <td class="num" style="color:var(--faint)">${r.seq}</td>
      <td style="min-width:150px"><b>${esc(r.name)}</b>${r.p.note?`<span class="sub">${esc(r.p.note)}</span>`:""}</td>
      <td class="num">${fmt(r.planStart)}</td><td class="num">${fmt(r.planEnd)}</td>
      <td class="n num">${r.days??"—"}${r.hol?`<span class="sub">+${r.hol} hol.</span>`:""}</td>
      <td>${r.p.actualStart?`<span class="num">${fmt(r.p.actualStart)}</span>`:r.status==="pending"?`<span class="num fc">${fmtN(r.fs)}</span>`:"—"}</td>
      <td>${r.status==="cast"?`<span class="num">${fmtN(r.fe)}</span>`:`<span class="num fc">${fmtN(r.fe)}</span><span class="sub">forecast</span>`}</td>
      <td class="n num">${vtxt}</td>
      <td>${statusPill(r)}</td>
      <td class="num" style="color:var(--muted)">${r.status==="pending"?"—":`${ck}/${CHECKS.length}`}</td>
      <td style="color:var(--muted);min-width:160px">${esc(r.remark)}</td></tr>`;}).join("")||`<tr><td colspan="11" class="empty">No slabs match this filter.</td></tr>`;
  return `<section class="panel">
    <div class="panel-head"><div><h3>Slab cycle</h3><p>Each slab moves through ${STAGES.map(s=>s.n.toLowerCase()).join(", ")}.</p></div>
      <div class="tabs" role="group" aria-label="Building"><button data-tab="all" aria-pressed="false">All wings</button>${cs.map(x=>`<button data-tab="${x.t.key}" aria-pressed="${x.t.key===S.tab}"><span class="swatch" style="margin:0;background:${tcol(x.t.key)}"></span>${esc(x.t.name)}</button>`).join("")}</div></div>
    <div class="panel-head">
      <div class="filters">${[["all","All slabs"],["next","Current & next 5"],["late","Behind plan"]].map(([k,l])=>`<button class="chip" data-filter="${k}" aria-pressed="${S.filter===k}">${l}</button>`).join("")}</div>
      <div class="hint">${w?"Tap a row to update its stage.":"View only."} Var. = days against the baseline cast date.</div></div>
    ${c.t.baselineNote?`<div class="tw-note">${esc(c.t.baselineNote)}</div>`:""}
    <div class="tablewrap"><table style="min-width:1020px">
      <thead><tr><th>#</th><th>Slab</th><th>Plan start</th><th>Plan cast</th><th class="n">Days</th><th>Actual start</th><th>Cast date</th><th class="n">Var.</th><th>Stage</th><th>Checks</th><th>Remarks</th></tr></thead>
      <tbody>${trs}</tbody></table></div>
  </section>`;
}

function worksCells(k){const base=(S.works[k]&&S.works[k].cells)||{},pend=S.worksPending[k]||{};const out={};for(const f of new Set([...Object.keys(base),...Object.keys(pend)]))out[f]={...(base[f]||{}),...(pend[f]||{})};return out;}
function vWorks(cs){
  const c=cs.find(c=>c.t.key===S.worksTab), w=canW();
  const floors=c.rows.filter(r=>!r.name.startsWith("OHT"));
  const cells=worksCells(c.t.key);
  const pct=ACTS.map(a=>{const done=floors.filter(f=>(cells[f.id]||{})[a.k]==="done").length,wip=floors.filter(f=>(cells[f.id]||{})[a.k]==="wip").length;
    return `<div><span><b>${a.n}</b> <span class="muted">${done}/${floors.length}${wip?` · ${wip} ongoing`:""}</span></span><span class="bar"><i style="width:${done/floors.length*100}%;background:var(--ok)"></i><i style="width:${wip/floors.length*100}%;background:var(--prog-fill)"></i></span></div>`}).join("");
  const trs=[...floors].reverse().map(f=>{
    const st=f.status==="cast"?`<span class="struct" style="color:var(--cast)">Cast</span>`:f.status==="progress"?`<span class="struct" style="color:var(--prog)">${esc(stageName(f.p))}</span>`:`<span class="struct" style="color:var(--faint)">—</span>`;
    return `<tr><td><b>${esc(f.name.replace(/ Slab/,""))}</b></td><td>${st}</td>${ACTS.map(a=>{const v=(cells[f.id]||{})[a.k]||"";const cls=v==="done"?"done":v==="wip"?"wip":"";
      return `<td><button class="cell ${cls}" data-cell="${f.id}|${a.k}" ${w?"":"disabled"} aria-label="${esc(f.name)} ${a.n}: ${v==="done"?"done":v==="wip"?"in progress":"not started"}">${v==="done"?"Done":v==="wip"?"On":"·"}</button></td>`}).join("")}</tr>`}).join("");
  return `<section class="panel">
    <div class="panel-head"><div><h3>Floor-wise works</h3><p>Finishing and services, floor by floor. ${w?"Tap a cell to cycle: not started → ongoing → done.":""}</p></div>
      <div class="tabs" role="group" aria-label="Building">${cs.map(x=>`<button data-wtab="${x.t.key}" aria-pressed="${x.t.key===S.worksTab}"><span class="swatch" style="margin:0;background:${tcol(x.t.key)}"></span>${esc(x.t.name)}</button>`).join("")}</div></div>
    <div class="pct">${pct}</div>
    <div class="tablewrap" style="max-height:70vh"><table class="matrix">
      <thead><tr><th>Floor</th><th>Structure</th>${ACTS.map(a=>`<th>${a.n}</th>`).join("")}</tr></thead>
      <tbody>${trs}</tbody></table></div>
  </section>`;
}

function matEntries(){return Object.values(S.mats).flatMap(m=>Object.entries(m.items||{}).map(([id,i])=>({...i,id,date:m.date,type:i.type||"in"}))).filter(i=>!i.void&&i.material);}
function matStats(){
  const all=matEntries(), month=todayIso().slice(0,7), st={};
  for(const m of MATS)st[m.k]={inAll:0,usedAll:0,inM:0,usedM:0,theo:0,theoUsed:0,byT:{},lastIn:null};
  for(const i of all){const s=st[i.material]||st.other, q=+i.qty||0;
    if(i.type==="used"){s.usedAll+=q;if(i.date.startsWith(month))s.usedM+=q;if(+i.theo>0){s.theo+=+i.theo;s.theoUsed+=q;}s.byT[i.tower]=(s.byT[i.tower]||0)+q;}
    else{s.inAll+=q;if(i.date.startsWith(month))s.inM+=q;if(!s.lastIn||i.date>s.lastIn)s.lastIn=i.date;}}
  return {all,st};
}
const wastage=s=>s.theo>0?((s.theoUsed-s.theo)/s.theo*100):null;
/* ---- Steel and RMC ordered till date against the Strubuild BOQ (Rafi Sir, 1 Dec 2026, from the Purchase Excel sheets) ---- */
function vOrders(){
  const O=(S.orders||{}).signature;if(!O)return "";
  const B=O.boq||{},st=B.stage||{},full=B.full||{},ex=st.extra||{};
  const q=v=>v==null?"—":fmtQty(Math.round(v*100)/100);
  const df=v=>{if(v==null)return "—";const r=Math.round(v*10)/10;return r===0?"0":`<b style="color:${r>0?"var(--late)":"var(--ok)"}">${r>0?"+":"−"}${fmtQty(Math.abs(r))}</b>`;};
  // steel by dia
  const sd={};for(const r of O.steel.rows)for(const [d,v] of Object.entries(r.dias||{}))sd[d]=(sd[d]||0)+v;
  const sTot=O.steel.rows.reduce((x,r)=>x+(+r.total||0),0), sSplit=Object.values(sd).reduce((x,v)=>x+v,0);
  const dias=["8","10","12","16","20","25","32"];
  const sb=d=>(st.dias?.[d]||0)+((ex.piles&&ex.piles.dias||{})[d]||0);
  const sRows=dias.map(d=>`<tr><td><b>${d} mm</b></td><td class="n num">${q(sd[d]||0)}</td><td class="n num">${q(sb(d))}</td><td class="n num">${df((sd[d]||0)-sb(d))}</td><td class="n num">${q(full.dias?.[d])}</td><td class="n num">${q((full.dias?.[d]||0)-(sd[d]||0))}</td></tr>`).join("");
  const sbT=dias.reduce((x,d)=>x+sb(d),0);
  // rmc by grade
  const rg={...(O.rmc.opening.grades||{})};for(const r of O.rmc.rows)rg[r.grade]=(rg[r.grade]||0)+r.qty;
  const grades=["PCC","M30","M35","M40","M45","M50","M60"];
  const ord=g=>g==="PCC"?(rg.M10||0)+(rg.M15||0):(rg[g]||0), rb=g=>g==="PCC"?(ex.pcc?.rmc||0):(st.grades?.[g]||0), rf=g=>g==="PCC"?(ex.pcc?.rmc||0):(full.grades?.[g]||0);
  const rRows=grades.map(g=>`<tr><td><b>${g==="PCC"?"M10 + M15 (PCC / levelling)":g}</b></td><td class="n num">${q(ord(g))}</td><td class="n num">${q(rb(g))}</td><td class="n num">${df(ord(g)-rb(g))}</td><td class="n num">${q(rf(g))}</td><td class="n num">${q(rf(g)-ord(g))}</td></tr>`).join("");
  const rOrd=grades.reduce((x,g)=>x+ord(g),0), rbT=grades.reduce((x,g)=>x+rb(g),0)+(ex.piles?.rmc||0), rfT=full.rmc||0;
  const head=`<thead><tr><th></th><th class="n">Ordered till date</th><th class="n">Strubuild BOQ: work so far</th><th class="n">Difference</th><th class="n">Strubuild BOQ: whole project</th><th class="n">Still to order</th></tr></thead>`;
  const byMonth={};for(const r of O.steel.rows){const m=r.date.slice(0,7);(byMonth[m]=byMonth[m]||{s:0,r:0}).s+=+r.total||0;}for(const r of O.rmc.rows){const m=r.date.slice(0,7);(byMonth[m]=byMonth[m]||{s:0,r:0}).r+=r.qty;}
  return `<section class="panel"><div class="panel-head"><div><h3>Steel and RMC: ordered till date against the Strubuild BOQ</h3>
      <p>From Purchase's steel and RMC sheets (to ${fmt(O.steel.rows.map(r=>r.date).sort().pop())} for steel, ${fmt(O.rmc.rows.map(r=>r.date).sort().pop())} for RMC) and ${esc(B.source||"the Strubuild BOQ")}. "Work so far" is the BOQ for ${esc(st.label||"the foundation")}. Difference = ordered − BOQ: <b style="color:var(--late)">+</b> ordered more than the BOQ for the work so far, <b style="color:var(--ok)">−</b> less.</p></div></div>
    <h4 style="margin:4px 0">Steel (MT)</h4>
    <div class="tablewrap"><table style="min-width:720px">${head}<tbody>${sRows}
      <tr style="font-weight:800"><td>Total</td><td class="n num">${q(sTot)}</td><td class="n num">${q(sbT)}</td><td class="n num">${df(sTot-sbT)}</td><td class="n num">${q(full.steel)}</td><td class="n num">${q((full.steel||0)-sTot)}</td></tr></tbody></table></div>
    <p class="hint" style="margin:4px 0 0">${O.steel.rows.length} steel deliveries${O.steel.bindingWire?" plus 1 MT binding wire":""}. The sizes add up to ${q(sSplit)} MT; the sheet's row totals come to ${q(sTot)} MT (some rows' sizes don't add up to their total, e.g. 11 Feb 2026). BOQ includes 5% wastage; work so far includes the shore piles (${q(ex.piles?.steel)} MT).</p>
    <h4 style="margin:14px 0 4px">RMC (m³)</h4>
    <div class="tablewrap"><table style="min-width:720px">${head}<tbody>${rRows}
      ${ex.piles?`<tr><td><b>Shore piles</b> <span class="muted">(grade not split)</span></td><td class="n num">in grades above</td><td class="n num">${q(ex.piles.rmc)}</td><td class="n num">—</td><td class="n num">${q(ex.piles.rmc)}</td><td class="n num">—</td></tr>`:""}
      <tr style="font-weight:800"><td>Total</td><td class="n num">${q(rOrd)}</td><td class="n num">${q(rbT)}</td><td class="n num">${df(rOrd-rbT)}</td><td class="n num">${q(rfT)}</td><td class="n num">${q(rfT-rOrd)}</td></tr></tbody></table></div>
    <p class="hint" style="margin:4px 0 0">Includes ${q(Object.values(O.rmc.opening.grades||{}).reduce((x,v)=>x+v,0))} m³ ordered ${fmt(O.rmc.opening.from)} to ${fmt(O.rmc.opening.to)} (the sheet's opening total by grade) and ${O.rmc.rows.length} deliveries after that. BOQ includes 1.5% wastage.</p>
    <details><summary class="hint" style="cursor:pointer">Ordered month by month</summary><div class="tablewrap"><table><thead><tr><th>Month</th><th class="n">Steel (MT)</th><th class="n">RMC (m³)</th></tr></thead><tbody>${Object.keys(byMonth).sort().map(m=>`<tr><td>${MON[+m.slice(5)-1]} ${m.slice(0,4)}</td><td class="n num">${q(byMonth[m].s)}</td><td class="n num">${q(byMonth[m].r)}</td></tr>`).join("")}</tbody></table></div></details>
  </section>`;
}
function vMaterials(){
  const {all,st}=matStats(), w=canW(), f=S.matFilter||"all", mk=S.matKind||"all";
  const steel=st.steel, rmc=st.rmc, ws=wastage(steel), wr=wastage(rmc);
  const head=`<section class="kpis">
    <div class="kpi" style="--tone:var(--t2);--tint:#EEE8F4"><span class="ic">${icon("steel")}</span><span class="eyebrow">Steel received to date</span><span class="v">${fmtQty(steel.inAll)}<small> MT</small></span><span class="s">${fmtQty(steel.inM)} MT this month${steel.lastIn?` · last ${fmtS(steel.lastIn)}`:""}</span></div>
    <div class="kpi" style="--tone:var(--t2);--tint:#EEE8F4"><span class="ic">${icon("steel")}</span><span class="eyebrow">Steel used to date</span><span class="v">${fmtQty(steel.usedAll)}<small> MT</small></span><span class="s">${fmtQty(steel.usedM)} MT this month${ws!=null?` · ${ws>=0?"+":""}${ws.toFixed(1)}% vs BBS`:""}</span></div>
    <div class="kpi ${steel.inAll-steel.usedAll<0?"alert":""}" style="--tone:var(--t2);--tint:#EEE8F4"><span class="ic">${icon("steel")}</span><span class="eyebrow">Steel balance on site</span><span class="v">${fmtQty(steel.inAll-steel.usedAll)}<small> MT</small></span><span class="s">Received minus used</span></div>
    <div class="kpi" style="--tone:var(--t3);--tint:#DFF3F5"><span class="ic">${icon("mixer")}</span><span class="eyebrow">RMC received to date</span><span class="v">${fmtQty(rmc.inAll)}<small> m³</small></span><span class="s">${fmtQty(rmc.inM)} m³ this month${rmc.lastIn?` · last ${fmtS(rmc.lastIn)}`:""}</span></div>
    <div class="kpi" style="--tone:var(--t3);--tint:#DFF3F5"><span class="ic">${icon("mixer")}</span><span class="eyebrow">RMC poured to date</span><span class="v">${fmtQty(rmc.usedAll)}<small> m³</small></span><span class="s">${fmtQty(rmc.usedM)} m³ this month${wr!=null?` · ${wr>=0?"+":""}${wr.toFixed(1)}% vs design`:""}</span></div>
    <div class="kpi" style="--tone:var(--t3);--tint:#DFF3F5"><span class="ic">${icon("mixer")}</span><span class="eyebrow">RMC unaccounted</span><span class="v">${fmtQty(rmc.inAll-rmc.usedAll)}<small> m³</small></span><span class="s">Received minus poured (returns, waste)</span></div>
  </section>`;
  const stock=MATS.filter(m=>m.k!=="other").map(m=>{const s=st[m.k];return `<tr><td><b>${m.n}</b></td><td class="n num">${fmtQty(s.inAll)}</td><td class="n num">${fmtQty(s.usedAll)}</td><td class="n num" style="font-weight:600;${s.inAll-s.usedAll<0?"color:var(--late)":""}">${m.k==="rmc"?"—":fmtQty(s.inAll-s.usedAll)}</td><td class="n num">${fmtQty(s.inM)}</td><td class="n num">${fmtQty(s.usedM)}</td><td class="num">${s.lastIn?fmt(s.lastIn):"—"}</td><td>${m.u}</td></tr>`}).join("");
  const byT=TAGS().map(([k,n])=>{const a=st.steel.byT[k]||0,b=st.rmc.byT[k]||0;return a||b||S.towers.some(t=>t.key===k)?`<tr><td><b>${esc(n)}</b></td><td class="n num">${fmtQty(a)}</td><td class="n num">${fmtQty(b)}</td></tr>`:""}).join("");
  let list=all;if(f!=="all")list=list.filter(i=>i.type===f);if(mk!=="all")list=list.filter(i=>i.material===mk);
  list.sort((a,b)=>b.date.localeCompare(a.date)||String(b.at).localeCompare(String(a.at)));
  const slabName=id=>{const x=id&&findSlab(id);return x?x.s.name:""};
  const rows=list.slice(0,150).map(i=>{const m=MATS.find(x=>x.k===i.material)||MATS[6];
    const detail=i.type==="used"?[slabName(i.slab),+i.theo>0?`design ${fmtQty(+i.theo)} ${esc(i.unit||m.u)}`:"",i.note].filter(Boolean).map(esc).join(" · "):[i.supplier,i.challan?`challan ${i.challan}`:""].filter(Boolean).map(esc).join(" · ");
    return `<tr><td class="num">${fmt(i.date)}</td><td>${i.type==="used"?`<span class="pill prog">Used</span>`:`<span class="pill okp">Received</span>`}</td><td><b>${esc(i.material==="other"?(i.spec||"Other"):m.n)}</b>${i.material!=="other"&&i.spec?`<span class="sub">${esc(i.spec)}</span>`:""}</td><td class="n num">${fmtQty(+i.qty||0)} ${esc(i.unit||m.u)}</td><td>${esc(tname(i.tower))}</td><td style="color:var(--muted)">${detail||"—"}</td>
      <td>${w&&!String(i.id).startsWith("pour-")?`<button class="btn small ghost" data-voidmat="${i.date}|${i.id}">Remove</button>`:""}</td></tr>`}).join("")||`<tr><td colspan="7" class="empty">Nothing logged yet.</td></tr>`;
  return `${vOrders()}${head}
    ${w?`<section class="quick"><button class="qa" data-newmat="in" style="--tone:var(--t2);--tint:#EEE8F4"><span class="ic">${icon("materials")}</span><span class="qt"><b>Log receipt</b><span class="qs">Delivery with challan no.</span></span></button><button class="qa" data-newmat="used" style="--tone:var(--t3);--tint:#DFF3F5"><span class="ic">${icon("box")}</span><span class="qt"><b>Log consumption</b><span class="qs">Steel issued, RMC poured</span></span></button></section>`:""}
    <div class="two">
      <section class="panel"><div class="panel-head"><div><h3>Stock to date</h3><p>All receipts and consumption since the start.</p></div></div>
        <div class="tablewrap"><table style="min-width:620px"><thead><tr><th>Material</th><th class="n">Received</th><th class="n">Used</th><th class="n">Balance</th><th class="n">In this month</th><th class="n">Used this month</th><th>Last delivery</th><th>Unit</th></tr></thead><tbody>${stock}</tbody></table></div></section>
      <section class="panel"><div class="panel-head"><div><h3>Consumption by building</h3><p>Steel and RMC used to date.</p></div></div>
        <div class="tablewrap"><table><thead><tr><th>Building</th><th class="n">Steel (MT)</th><th class="n">RMC (m³)</th></tr></thead><tbody>${byT}</tbody></table></div></section>
    </div>
    <section class="panel">
      <div class="panel-head"><div><h3>Material register</h3><p>Every delivery and every quantity used, with dates. Pours logged on a slab appear here automatically.</p></div></div>
      <div class="panel-head"><div class="filters">${[["all","All"],["in","Receipts"],["used","Consumption"]].map(([k,l])=>`<button class="chip" data-matf="${k}" aria-pressed="${f===k}">${l}</button>`).join("")}</div>
        <div class="filters">${[["all","All materials"],...MATS.map(m=>[m.k,m.n])].map(([k,l])=>`<button class="chip" data-matk="${k}" aria-pressed="${mk===k}">${l}</button>`).join("")}</div></div>
      <div class="tablewrap"><table style="min-width:860px"><thead><tr><th>Date</th><th>Type</th><th>Material</th><th class="n">Qty</th><th>Building</th><th>Details</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    </section>`;
}

function vIssues(){
  const hs=[...S.hind].sort((a,b)=>(a.status==="resolved")-(b.status==="resolved")||String(b.from||"").localeCompare(String(a.from||"")));
  const slabName=(k,id)=>{const t=S.towers.find(t=>t.key===k);return t?(t.slabs.find(s=>s.id===id)||{}).name||"":""};
  const items=hs.map(h=>`<li class="hitem ${h.status==="resolved"?"resolved":""}">
      <div class="row1"><span class="cat">${esc(h.category)}</span>${h.status==="resolved"?`<span class="pill cast">Resolved ${fmt(h.resolvedOn)}</span>`:`<span class="pill late">Open</span>`}</div>
      <div class="meta">${esc(tname(h.tower))}${h.slab?" · "+esc(slabName(h.tower,h.slab)):""} · from ${fmt(h.from)}${h.daysLost?` · ${plural(+h.daysLost,"day")} lost`:""}</div>
      ${h.description?`<p>${esc(h.description)}</p>`:""}
      ${h.photo?`<a class="hphoto" href="/api/site?photo=${encodeURIComponent(h.photo)}" target="_blank" rel="noopener"><img src="/api/site?photo=${encodeURIComponent(h.photo)}" alt="Photo of the problem" loading="lazy"></a>`:""}
      ${(h.status!=="resolved"&&canW())||S.canEdit?`<div style="display:flex;gap:8px">${h.status!=="resolved"&&canW()?`<button class="btn small" data-resolve="${esc(h.id)}">Mark resolved</button>`:""}${S.canEdit?`<button class="btn small ghost" data-delh="${esc(h.id)}" style="color:var(--late)">Delete</button>`:""}</div>`:""}</li>`).join("")||`<li class="empty">No hindrances logged.</li>`;
  const lost=S.hind.reduce((a,h)=>a+(+h.daysLost||0),0);
  return `<div class="two">
    <section class="panel"><div class="panel-head"><div><h3>Hindrance register</h3><p>${plural(S.hind.length,"entry")} · ${plural(lost,"day")} lost in total. Use this for delay claims against the schedule conditions.</p></div>${canW()?`<button class="btn primary" data-newh="1">Log hindrance</button>`:""}</div><ul class="hlist">${items}</ul></section>
    <section class="panel"><div class="panel-head"><h3>Recent site activity</h3></div><ul class="feed" id="feed"></ul></section></div>`;
}

async function renderFeed(){
  const items=[];
  for(const t of S.towers)for(const s of t.slabs){const p=S.progress[s.id];if(p&&p.updatedAt){
    const what=p.status==="cast"?`marked <b>${esc(s.name)}</b> cast on ${fmt(p.actualEnd)}`:p.status==="progress"?`moved <b>${esc(s.name)}</b> to ${esc(stageName(p).toLowerCase())}`:`reset <b>${esc(s.name)}</b> to not started`;
    items.push({at:p.updatedAt,by:p.updatedBy,html:`${what} <span class="muted">· ${esc(t.name)}</span>`});}}
  for(const d of Object.values(S.dpr))if(d.submittedAt)items.push({at:d.updatedAt||d.submittedAt,by:d.updatedBy||d.submittedBy,html:`submitted the DPR for ${fmt(d.date)} <span class="muted">· ${d.total||0} workers, ${(d.work||[]).length} activities</span>`});
  for(const h of S.hind){items.push({at:h.createdAt,by:h.createdBy,html:`logged a hindrance: <b>${esc(h.category)}</b> <span class="muted">· ${esc(tname(h.tower))}</span>`});
    if(h.status==="resolved"&&h.resolvedAt)items.push({at:h.resolvedAt,by:h.resolvedBy,html:`resolved hindrance: <b>${esc(h.category)}</b>`});}
  for(const m of Object.values(S.mats))for(const i of Object.values(m.items||{}))if(!i.void&&i.at){const mt=MATS.find(x=>x.k===i.material)||MATS[6];items.push({at:i.at,by:i.by,html:`${i.type==="used"?"recorded use of":"received"} ${fmtQty(+i.qty||0)} ${esc(i.unit||mt.u)} of ${esc(i.material==="other"?i.spec||"material":mt.n)} <span class="muted">· ${esc(tname(i.tower))}</span>`});}
  items.sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  const top=items.slice(0,12);
  const ids=[...new Set(top.map(i=>i.by).filter(Boolean))];
  let ps={};if(S.user&&ids.length){try{ps=await S.user.profiles(ids);}catch(e){}}
  const el=$("#feed");if(!el)return;
  el.innerHTML=top.map(i=>{const p=i.by&&ps[i.by];const name=p&&p.name?esc(p.name):(i.by?"Someone":"Initial schedule");
    return `<li>${p?`<img alt="" src="${esc(p.avatarUrl)}">`:`<span class="av"></span>`}<div><p><b>${name}</b> ${i.html}</p><div class="when">${ago(i.at)}</div></div></li>`}).join("")||`<li class="empty" style="display:block">No activity yet.</li>`;
}
async function renderDprBy(){const el=$("#dprBy");if(!el||!el.dataset.by||!S.user)return;const ps=await S.user.profiles([el.dataset.by]);const n=ps[el.dataset.by]&&ps[el.dataset.by].name;if(n&&$("#dprBy")===el)el.textContent=`By ${n} · `+el.textContent;}

/* ================= reports ================= */
function periodRange(){
  const T=d2n(todayIso()), dow=(new Date(T*DAY).getUTCDay()+6)%7, d=new Date(T*DAY), y=d.getUTCFullYear(), m=d.getUTCMonth();
  const r=S.rep||{p:"week"};
  const ms=Math.round(Date.UTC(y,m,1)/DAY), pms=Math.round(Date.UTC(y,m-1,1)/DAY);
  switch(r.p){
    case "lastweek":return [T-dow-7,T-dow-1,"Last week"];
    case "month":return [ms,T,"This month"];
    case "lastmonth":return [pms,ms-1,"Last month"];
    case "custom":{const a=d2n(r.from)??T-29,b=Math.min(d2n(r.to)??T,T);return [Math.min(a,b),b,"Custom"];}
    case "all":{const first=Math.min(d2n(S.towers[0].baselineDate)||T,...Object.keys(S.dpr).map(d2n));return [first,T,"Project to date"];}
    default:return [T-dow,T,"This week"];
  }
}
function buildReport(){
  const [a,b,label]=periodRange(), inR=iso=>{const n=d2n(iso);return n!=null&&n>=a&&n<=b};
  const days=[...Array(b-a+1)].map((_,i)=>n2d(a+i));
  const dprs=days.map(getDpr).filter(Boolean);
  const manDays=dprs.reduce((x,d)=>x+(+d.total||0),0), peak=dprs.reduce((x,d)=>Math.max(x,+d.total||0),0);
  const trades={};for(const d of dprs)for(const l of d.labour||[])trades[l.trade]=(trades[l.trade]||0)+(+l.count||0);
  const rain=dprs.filter(d=>/^Heavy rain/.test(d.weather||"")).length;
  const cs=S.towers.map(compute);
  const bld=cs.map(c=>{const cast=c.rows.filter(r=>r.status==="cast"&&inR(r.p.actualEnd)), plan=c.rows.filter(r=>inR(r.planEnd));
    const cells=(S.works[c.t.key]&&S.works[c.t.key].cells)||{};let fin=0;const finBy={};
    for(const f in cells)for(const k in cells[f])if(k.endsWith("_d")&&cells[f][k]&&inR(cells[f][k])&&cells[f][k.slice(0,-2)]==="done"){fin++;const an=(ACTS.find(x=>x.k===k.slice(0,-2))||{}).n||k;finBy[an]=(finBy[an]||0)+1;}
    return {c,cast,plan,fin,finBy};});
  const ents=matEntries(), mat=MATS.map(m=>{const e=ents.filter(i=>i.material===m.k);const sum=(arr)=>arr.reduce((x,i)=>x+(+i.qty||0),0);
    return {m,inP:sum(e.filter(i=>i.type!=="used"&&inR(i.date))),usedP:sum(e.filter(i=>i.type==="used"&&inR(i.date))),inAll:sum(e.filter(i=>i.type!=="used"&&d2n(i.date)<=b)),usedAll:sum(e.filter(i=>i.type==="used"&&d2n(i.date)<=b))};}).filter(x=>x.inAll||x.usedAll||["steel","rmc"].includes(x.m.k));
  const hind=S.hind.filter(h=>inR(h.from)), lost=hind.reduce((x,h)=>x+(+h.daysLost||0),0);
  const acts=[];for(const d of dprs)for(const w of d.work||[])acts.push({date:d.date,...w});
  return {a,b,label,days,dprs,manDays,peak,trades,rain,bld,mat,hind,lost,acts};
}
function rpBars(R){
  const W=1000,H=170,L=40,R0=10,Tp=10,B=28,N=R.days.length,bw=(W-L-R0)/N;
  const vals=R.days.map(d=>{const x=getDpr(d);return x?+x.total||0:null});const yMax=Math.max(50,Math.ceil(Math.max(0,...vals.filter(v=>v!=null))/50)*50);
  const Y=v=>H-B-v/yMax*(H-B-Tp);let g="";
  for(let v=0;v<=yMax;v+=yMax/2)g+=`<line x1="${L}" x2="${W-R0}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L-6}" y="${Y(v)+4}" text-anchor="end">${v}</text>`;
  const every=Math.max(1,Math.ceil(N/10));
  R.days.forEach((d,i)=>{const x=L+i*bw,v=vals[i];
    g+=v!=null?`<rect x="${x+bw*.15}" y="${Y(v)}" width="${bw*.7}" height="${Math.max(1,H-B-Y(v))}" rx="2" fill="var(--accent)"><title>${fmt(d)}: ${v}</title></rect>`:`<rect x="${x+bw*.15}" y="${H-B-3}" width="${bw*.7}" height="3" fill="var(--late)" opacity=".5"><title>${fmt(d)}: no DPR</title></rect>`;
    if(i%every===0)g+=`<text x="${x+bw/2}" y="${H-B+17}" text-anchor="middle">${fmtS(d)}</text>`;});
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily manpower in the period">${g}</svg>`;
}
function vReports(){
  const R=buildReport(), p=(S.rep||{}).p||"week";
  const avgM=R.dprs.length?Math.round(R.manDays/R.dprs.length):0;
  const castN=R.bld.reduce((x,b)=>x+b.cast.length,0), planN=R.bld.reduce((x,b)=>x+b.plan.length,0);
  const st=R.mat.find(x=>x.m.k==="steel")||{}, rm=R.mat.find(x=>x.m.k==="rmc")||{};
  const periods=[["week","This week"],["lastweek","Last week"],["month","This month"],["lastmonth","Last month"],["all","Project to date"],["custom","Custom"]];
  const tmax=Math.max(1,...Object.values(R.trades));
  const bRows=R.bld.map(b=>`<tr><td><span class="swatch" style="background:${tcol(b.c.t.key)}"></span><b>${esc(b.c.t.name)}</b></td>
    <td>${b.cast.length?`<b>${b.cast.length}</b> · ${b.cast.map(r=>esc(r.name.replace(/ Slab/,""))).join(", ")}`:"<span class='muted'>None</span>"}</td>
    <td>${b.plan.length?`${b.plan.length} · ${b.plan.map(r=>esc(r.name.replace(/ Slab/,""))).join(", ")}`:"<span class='muted'>None</span>"}</td>
    <td>${b.c.cur?`${esc(b.c.cur.name)}<span class="sub">${esc(stageName(b.c.cur.p))}</span>`:"Structure complete"}</td>
    <td>${delayChip(b.c.delay)}</td><td>${b.fin?`<b>${b.fin}</b><span class="sub">${Object.entries(b.finBy).map(([k,v])=>`${esc(k)} ${v}`).join(", ")}</span>`:"<span class='muted'>0</span>"}</td></tr>`).join("");
  const mRows=R.mat.map(x=>`<tr><td><b>${x.m.n}</b></td><td class="n">${fmtQty(x.inP)}</td><td class="n">${fmtQty(x.usedP)}</td><td class="n">${fmtQty(x.inAll)}</td><td class="n">${fmtQty(x.usedAll)}</td><td class="n" style="font-weight:700">${x.m.k==="rmc"?"—":fmtQty(x.inAll-x.usedAll)}</td><td>${x.m.u}</td></tr>`).join("");
  const hRows=R.hind.map(h=>`<tr><td>${fmt(h.from)}</td><td>${esc(tname(h.tower))}</td><td><b>${esc(h.category)}</b><span class="sub">${esc(h.description||"")}</span></td><td class="n">${+h.daysLost||0}</td><td>${h.status==="resolved"?`<span class="pill cast">Resolved</span>`:`<span class="pill late">Open</span>`}</td></tr>`).join("");
  const actBy=TAGS().map(([k,n])=>{const a=R.acts.filter(x=>x.tag===k);if(!a.length)return"";
    return `<div class="workgroup" style="--wc:${k==="sale"?"var(--ink)":k==="site"?"var(--muted)":tcol(k)}"><h4>${esc(n)}</h4><ul style="margin:0;padding-left:18px;font-size:14px">${(()=>{const m=new Map();for(const x of a){const key=x.text.toLowerCase().replace(/\s+/g," ").trim();const o=m.get(key)||{text:x.text,dates:[]};o.dates.push(x.date);m.set(key,o);}
      return [...m.values()].map(o=>{o.dates.sort();const n=o.dates.length;return `<li>${esc(o.text)} <span class="muted">· ${n>1?`${n} days, ${fmtS(o.dates[0])} to ${fmtS(o.dates[n-1])}`:fmtS(o.dates[0])}</span></li>`}).join("")})()}</ul></div>`}).join("");
  return `<section class="panel">
      <div class="panel-head"><div><h3>Progress report</h3><p>${fmt(n2d(R.a))} to ${fmt(n2d(R.b))} · ${plural(R.days.length,"day")}</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" data-rpcopy="1">Copy summary</button>${S.dl?`<button class="btn small primary" data-rpcsv="1">Download CSV</button>`:""}</div></div>
      <div class="filters">${periods.map(([k,l])=>`<button class="chip" data-rp="${k}" aria-pressed="${p===k}">${l}</button>`).join("")}</div>
      ${p==="custom"?`<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><label class="hint" for="rp-from">From</label><input type="date" id="rp-from" max="${todayIso()}" value="${n2d(R.a)}" class="dateinp"><label class="hint" for="rp-to">To</label><input type="date" id="rp-to" max="${todayIso()}" value="${n2d(R.b)}" class="dateinp"></div>`:""}
    </section>
    <section class="kpis">
      <div class="kpi ${R.dprs.length<R.days.length?"alert":""}" style="--tone:var(--t1);--tint:#E3ECF5"><span class="ic">${icon("dpr")}</span><span class="eyebrow">DPRs received</span><span class="v">${R.dprs.length}<small> / ${R.days.length} days</small></span><span class="s">${R.days.length-R.dprs.length?`${plural(R.days.length-R.dprs.length,"day")} missing`:"Every day reported"}</span></div>
      <div class="kpi" style="--tone:var(--t1);--tint:#E3ECF5"><span class="ic">${icon("users")}</span><span class="eyebrow">Man-days</span><span class="v">${R.manDays.toLocaleString("en-IN")}</span><span class="s">Average ${avgM} a day · peak ${R.peak}</span></div>
      <div class="kpi" style="--tone:var(--ink);--tint:#E8E7F3"><span class="ic">${icon("slabs")}</span><span class="eyebrow">Slabs cast</span><span class="v">${castN}<small> / ${planN} planned</small></span><span class="s">All buildings, this period</span></div>
      <div class="kpi" style="--tone:var(--t2);--tint:#EEE8F4"><span class="ic">${icon("steel")}</span><span class="eyebrow">Steel</span><span class="v">${fmtQty(st.usedP||0)}<small> MT used</small></span><span class="s">${fmtQty(st.inP||0)} MT received</span></div>
      <div class="kpi" style="--tone:var(--t3);--tint:#DFF3F5"><span class="ic">${icon("mixer")}</span><span class="eyebrow">RMC</span><span class="v">${fmtQty(rm.usedP||0)}<small> m³ poured</small></span><span class="s">${fmtQty(rm.inP||0)} m³ received</span></div>
      <div class="kpi ${R.hind.length?"alert":""}" style="--tone:var(--ok);--tint:var(--ok-soft)"><span class="ic">${icon("issues")}</span><span class="eyebrow">Hindrances</span><span class="v">${R.hind.length}</span><span class="s">${plural(R.lost,"day")} lost · ${plural(R.rain,"rain day")}</span></div>
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Work progress by building</h3><p>Slabs cast against the baseline for this period, current stage, and finishing items completed.</p></div></div>
      <div class="tablewrap"><table style="min-width:880px"><thead><tr><th>Building</th><th>Slabs cast</th><th>Planned to cast</th><th>Now on</th><th>Programme</th><th>Finishing items done</th></tr></thead><tbody>${bRows}</tbody></table></div></section>
    <div class="two">
      <section class="panel"><div class="panel-head"><div><h3>Manpower</h3><p>Workers on site each day. Red ticks are days with no DPR.</p></div></div><div class="chart">${rpBars(R)}</div>
        <div class="tradebars">${Object.entries(R.trades).sort((x,y)=>y[1]-x[1]).map(([t,v])=>`<div class="tradebar"><span>${esc(t)}</span><span class="bar"><i style="width:${(v/tmax*100).toFixed(1)}%"></i></span><span class="n">${v}</span></div>`).join("")||`<span class="muted">No DPRs in this period.</span>`}</div>
        ${Object.keys(R.trades).length?`<p class="hint" style="margin:0">Man-days by trade.</p>`:""}</section>
      <section class="panel"><div class="panel-head"><div><h3>Quantities</h3><p>This period, and totals up to ${fmt(n2d(R.b))}.</p></div></div>
        <div class="tablewrap"><table style="min-width:560px"><thead><tr><th>Material</th><th class="n">Received</th><th class="n">Used</th><th class="n">Received to date</th><th class="n">Used to date</th><th class="n">Balance</th><th>Unit</th></tr></thead><tbody>${mRows}</tbody></table></div></section>
    </div>
    <section class="panel"><div class="panel-head"><h3>Hindrances this period</h3></div>
      <div class="tablewrap"><table style="min-width:520px"><thead><tr><th>From</th><th>Building</th><th>Cause</th><th class="n">Days lost</th><th>Status</th></tr></thead><tbody>${hRows||`<tr><td colspan="5" class="empty">None logged.</td></tr>`}</tbody></table></div></section>
    <section class="panel"><div class="panel-head"><div><h3>Activities carried out</h3><p>Every work item reported in the DPRs, by building.</p></div></div>${actBy||`<span class="muted">No work reported in this period.</span>`}</section>`;
}
function reportText(R){
  const L=[`*Dream Signature · Progress report*`,`${fmt(n2d(R.a))} to ${fmt(n2d(R.b))} (${R.label})`,""];
  L.push(`DPRs: ${R.dprs.length}/${R.days.length} days · Man-days ${R.manDays} (avg ${R.dprs.length?Math.round(R.manDays/R.dprs.length):0}/day)`);
  for(const b of R.bld)L.push(`${b.c.t.name}: ${b.cast.length} slab(s) cast${b.cast.length?` (${b.cast.map(r=>r.name.replace(/ Slab/,"")).join(", ")})`:""}, ${b.plan.length} planned · now ${b.c.cur?b.c.cur.name+" – "+stageName(b.c.cur.p):"complete"} · ${b.c.delay>0?b.c.delay+" days behind":b.c.delay<0?-b.c.delay+" days ahead":"on schedule"}${b.fin?` · ${b.fin} finishing items done`:""}`);
  L.push("");for(const x of R.mat)L.push(`${x.m.n}: received ${fmtQty(x.inP)} ${x.m.u}, used ${fmtQty(x.usedP)} ${x.m.u} (to date ${fmtQty(x.inAll)} in / ${fmtQty(x.usedAll)} used)`);
  L.push("",`Hindrances: ${R.hind.length} (${R.lost} days lost) · Rain days: ${R.rain}`);
  return L.join("\n");
}
function reportCsv(R){
  const q=v=>{const s=String(v??"");return /[",\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s};
  const rows=[["Dream Signature progress report",n2d(R.a),n2d(R.b)],[],["Summary"],["DPRs received",R.dprs.length,"of",R.days.length],["Man-days",R.manDays],["Peak manpower",R.peak],["Hindrances",R.hind.length,"days lost",R.lost],["Rain days",R.rain],[],
    ["Building","Slabs cast","Slabs cast (names)","Planned to cast","Now on","Stage","Days behind(+)/ahead(-)","Finishing items done"],
    ...R.bld.map(b=>[b.c.t.name,b.cast.length,b.cast.map(r=>r.name).join("; "),b.plan.length,b.c.cur?b.c.cur.name:"Complete",b.c.cur?stageName(b.c.cur.p):"",b.c.delay,b.fin]),[],
    ["Material","Unit","Received in period","Used in period","Received to date","Used to date","Balance"],...R.mat.map(x=>[x.m.n,x.m.u,x.inP,x.usedP,x.inAll,x.usedAll,x.m.k==="rmc"?"":x.inAll-x.usedAll]),[],
    ["Daily manpower"],["Date","Workers","Weather","Activities"],...R.days.map(d=>{const x=getDpr(d);return [d,x?x.total||0:"no DPR",x?x.weather||"":"",x?(x.work||[]).length:""]}),[],
    ["Trade","Man-days"],...Object.entries(R.trades),[],
    ["Hindrance from","Building","Cause","Description","Days lost","Status"],...R.hind.map(h=>[h.from,tname(h.tower),h.category,h.description,h.daysLost||0,h.status]),[],
    ["Date","Building","Activity"],...R.acts.map(a=>[a.date,tname(a.tag),a.text])];
  return rows.map(r=>r.map(q).join(",")).join("\r\n");
}


/* ================= Today (simple page for site staff) ================= */
function todayItems(){
  const T=todayIso(),out=[],isT=ts=>ts&&ts.slice(0,10)===T;
  for(const t of S.towers)for(const s of t.slabs){const p=S.progress[s.id];if(p&&isT(p.updatedAt))out.push(`${esc(t.name)}: ${esc(s.name)} ${p.status==="cast"?"marked cast":"moved to "+esc(stageName(p).toLowerCase())}`);}
  const d=getDpr(T);if(d)out.push(`Daily report sent · ${d.total||0} workers`);
  for(const h of S.hind)if(isT(h.createdAt))out.push(`Problem reported: ${esc(h.category)}`);
  const m=S.mats[T];if(m)for(const i of Object.values(m.items||{}))if(!i.void){const mt=MATS.find(x=>x.k===i.material)||MATS[6];out.push(`${i.type==="used"?"Used":"Received"} ${fmtQty(+i.qty||0)} ${esc(i.unit||mt.u)} ${esc(i.material==="other"?(i.spec||"material"):mt.n)}`);}
  return out;
}
/* ---- Deliveries expected: its own tab (Rafi Sir, 1 Dec 2026), not on the Today page ---- */
function vDeliveries(){
  if(!PO.data&&!PO.busy&&!PO.off)poLoad().then(()=>{if(S.view==="deliveries")render();}).catch(()=>{});
  if(!PO.data)return `<section class="panel"><p class="muted" style="margin:0">${PO.off?"Purchase is not available for your login.":"Loading the deliveries…"}</p></section>`;
  const exp=poExpected(),w=canW();
  const by={};for(const o of exp){(by[o.material]=by[o.material]||[]).push(o);}
  return `<section class="panel"><div class="panel-head"><div><h3>${L("Deliveries expected")}</h3><p>Everything Purchase has ordered for the site and not yet marked received. ${w?"When the truck arrives, tap It came and take a photo of the challan.":""}</p></div></div>
    ${exp.length?Object.keys(by).sort().map(m=>`<h4 style="margin:10px 0 6px">${esc(m)} <span class="muted" style="font-weight:500">· ${by[m].length}</span></h4><ul class="dlist">${by[m].map(o=>`<li><button type="button" ${w?`data-prcv="${esc(o.id)}"`:"disabled"}><span><b>${esc(o.material)} ${esc(o.spec)}</b><small>${esc(o.no)} · ${fmtQty(o.order.qty)} ${esc(o.unit)} from ${esc(o.order.vendor||"vendor")} · ordered ${fmtS((o.order.at||"").slice(0,10))}</small></span>${w?`<em>${L("It came")}</em>`:""}</button></li>`).join("")}</ul>`).join(""):`<p class="muted" style="margin:0">Nothing waiting. Every order has been received.</p>`}
  </section>`;
}
function vToday(cs){
  const T=todayIso(),d=getDpr(T),w=canW();
  const tick=icon("check");
  if(!PO.data&&!PO.busy&&!PO.off)poLoad().catch(()=>{});
  const pc=PO.data&&PO.data.can||{};
  const blds=cs.filter(c=>c.cur).map(c=>{const cur=c.cur,i=stageIdx(cur.p);
    const chips=STAGES.map((st,j)=>{const cls=j<i?"past":j===i?"now":"";
      return `<button type="button" class="chip2 ${cls}" ${w&&j>i?`data-qstage="${cur.id}:${st.k}"`:"disabled"}>${j<i?tick:""}${esc(L(({reinforcement:"Steel fixing",mep:"MEP sleeves",cast:"Cast",prepour:"Pre-pour checks"})[st.k]||st.n))}</button>`}).join("");
    return `<div class="bld" style="--wc:${tcol(c.t.key)}"><div class="bh"><b>${esc(c.t.name)} · ${esc(cur.name)}</b><span>${L("Now")}: ${esc(L(({reinforcement:"Steel fixing",mep:"MEP sleeves",prepour:"Pre-pour checks"})[(STAGES[stageIdx(cur.p)]||{}).k]||stageName(cur.p)))}</span></div><div class="chips">${chips}</div></div>`}).join("");
  const done=todayItems();
  const exp=poExpected(),mine=poMine();
  const tile=(attr,ic,title,sub,cls="")=>`<button type="button" class="four-b ${cls}" ${attr}><span class="ic">${icon(ic)}</span><b>${title}</b><small>${sub}</small></button>`;
  const four=w?`<section class="four">
      ${pc.request?tile('data-preq="1"',"box",L("Request material"),L("Steel, RMC, cement, anything")):""}
      ${tile('data-prec="1"',"materials",L("Material came in"),exp.length?`${exp.length} deliver${exp.length===1?"y":"ies"} expected`:L("Photo of the challan"))}
      ${tile('data-qdpr="1"',"dpr",d?L("Daily report ✓"):L("Daily report"),d?`Sent · ${d.total||0} workers`:L("Same as yesterday, change what is different"),d?"ok":"")}
      ${tile('data-newh="1"',"issues",L("Report a problem"),L("With a photo"),"warn")}
    </section>`:"";
  const ST={pending_approval:["wait","Waiting for Management"],requested:["go","Approved, Purchase to order"],ordered:["go","Ordered"],rejected:["no","Rejected"],cancelled:["no","Cancelled"]};
  const minePanel=mine.length?`<section class="panel"><div class="panel-head"><h3>${L("Your requests")}</h3></div><ul class="dlist mine">${mine.map(o=>{const st=ST[o.status]||["go",o.status];return `<li><div><span><b>${esc(o.material)} ${esc(o.spec)}</b><small>${esc(o.no)} · ${fmtQty(o.qty)} ${esc(o.unit)} for ${esc(o.building)} ${esc(o.floor)}</small>${o.status==="rejected"&&o.approval&&o.approval.note?`<small class="why">Reason: ${esc(o.approval.note)}</small>`:""}</span><i class="tag ${st[0]}">${st[1]}</i></div></li>`}).join("")}</ul></section>`:"";
  return `<section class="st-hello"><h1 id="stHello">Hello</h1><p>${wd(T)} ${fmt(T)} · ${d?L("Daily report done. Keep updating as work moves."):L("Tap what you need. The daily report is due by 6 pm.")}</p>${langSwitch()}</section>
  ${four}
  ${(()=>{const cd=cubesDue();return cd.length?`<section class="panel"><div class="panel-head"><h3>${L("Cube tests due")}</h3></div><ul class="dlist">${cd.map(({p,k,c})=>`<li><button type="button" data-cube="${esc(p.id)}:${k}"><span><b>${k==="d7"?"7-day":"28-day"} test · ${esc(p.grade)}</b><small>${esc(slabLabel(p.tower,p.slab))} · poured ${fmtS(p.date)} · ${c.late?"was due "+fmtS(c.due):"due today"}</small></span><em>${L("Enter result")}</em></button></li>`).join("")}</ul></section>`:"";})()}
  <section class="panel"><div class="panel-head"><h3>${L("Slab work")}</h3></div><p class="muted" style="margin:0 0 10px">${L("Tap the stage each slab has reached today.")}</p>${blds||`<p class="muted" style="margin:0">${L("All slabs are cast.")}</p>`}</section>
  ${minePanel}
  <section class="panel"><div class="panel-head"><h3>${L("Done today")}</h3></div>
    ${done.length?`<ul class="tlist">${done.map(x=>`<li>${tick}<span>${x}</span></li>`).join("")}</ul>`:`<p class="muted" style="margin:0">${L("Nothing entered yet today.")}</p>`}</section>
  ${w?`<p class="st-foot"><a href="#" data-newmat="used">${L("Log material used")}</a></p>`:""}
  ${S.canEdit&&!siteRole()?`<p class="st-foot">This is the page everyone on site sees when they open Construction.</p>`:`<p class="st-foot"><a href="#" data-showall="1">${L("Open the full dashboard")}</a></p>`}`;
}
async function renderTodayName(){
  const el=$("#stHello");if(!el||!S.user||!S.me)return;
  let n="";try{const ps=await S.user.profiles([S.me]);n=(ps[S.me]&&ps[S.me].name)||"";}catch(e){}
  const h=new Date().getHours(),g=h<12?"Good morning":h<17?"Good afternoon":"Good evening";
  if($("#stHello")===el)el.textContent=n?`${g}, ${n.split(/\s+/)[0]}`:g;
}

/* ---- Purchase on the Today page: ask for material, receive a delivery against its order (no rates or amounts here) ---- */
const PO={data:null,at:0,busy:null,off:false};
async function poApi(method,payload,qs=""){
  let r;try{r=await fetch("/api/me?purchase=1"+qs,{method,credentials:"same-origin",headers:{"Content-Type":"application/json"},body:payload?JSON.stringify(payload):undefined});}
  catch(e){throw {code:"unavailable",message:"No connection"};}
  const j=await r.json().catch(()=>({}));
  if(r.status===403&&method==="GET"){PO.off=true;throw {code:"denied",message:j.error||"No purchase access"};}
  if(!r.ok)throw {code:r.status>=500?"unavailable":"failed",message:j.error||"HTTP "+r.status};
  return j;
}
function poLoad(force){
  if(!force&&PO.data&&Date.now()-PO.at<45000)return Promise.resolve(PO.data);
  if(PO.busy)return PO.busy;
  PO.busy=poApi("GET").then(d=>{PO.data=d;PO.at=Date.now();PO.busy=null;if(S.view==="today"||S.view==="overview")render();return d;},e=>{PO.busy=null;throw e;});
  return PO.busy;
}
setInterval(()=>{if(!document.hidden&&S.view==="today"&&!PO.off)poLoad(true).catch(()=>{});},45000);
const poItems=o=>Array.isArray(o.items)&&o.items.length?o.items:[{spec:o.spec,qty:o.qty}];
const poOrders=()=>Object.values((PO.data&&PO.data.orders)||{}).filter(Boolean);
const poExpected=()=>poOrders().filter(o=>o.status==="ordered").sort((a,b)=>String(a.order&&a.order.at).localeCompare(String(b.order&&b.order.at)));
const poMine=()=>poOrders().filter(o=>o.requestedBy===S.me&&["pending_approval","requested","rejected"].includes(o.status)&&Date.now()-Date.parse(o.updatedAt||o.requestedAt)<14*DAY).sort((a,b)=>String(b.requestedAt).localeCompare(String(a.requestedAt))).slice(0,6);
// Quantity left on a floor's BOQ line, counted as the server counts it (received, else ordered, else requested).
function poBalance(line,mat){
  const f=mat==="RMC"?"rmc":mat==="Steel"?"steel":mat==="Cement"?"cement":null;
  const l=((PO.data&&PO.data.budget.lines)||[]).find(x=>x.key===line);
  if(!f||!l||l[f]==null)return null;
  const q=o=>["rejected","cancelled"].includes(o.status)?0:o.receipt?+o.receipt.qty||0:o.order?+o.order.qty||0:+o.qty||0;
  const used=((l.opening&&+l.opening[f])||0)+poOrders().filter(o=>o.line===line&&o.material===mat).reduce((a,o)=>a+q(o),0);
  return {budget:+l[f],left:+l[f]-used};
}
// A phone photo made small enough to send over site mobile data (about 200–400 KB).
function shrinkPhoto(file,max=1600,quality=.72){
  // read as a data: address (the page's security policy allows data: images, not blob:)
  return new Promise((ok,bad)=>{const fr=new FileReader();
    fr.onerror=()=>bad(new Error("That photo could not be opened. Take it again."));
    fr.onload=()=>{const img=new Image();
      img.onload=()=>{const k=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement("canvas");c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
        c.getContext("2d").drawImage(img,0,0,c.width,c.height);ok(c.toDataURL("image/jpeg",quality));};
      img.onerror=()=>bad(new Error("That photo could not be opened. Take it again."));img.src=fr.result;};
    fr.readAsDataURL(file);});
}

function openRequest(){
  const D=PO.data;if(!D){toast("Loading purchase details… try again in a moment.");poLoad().catch(()=>{});return;}
  const mats=Object.keys(D.materials);
  const byB={};for(const l of D.budget.lines)(byB[l.building]=byB[l.building]||[]).push(l);
  const lineOpts=Object.entries(byB).map(([b,ls])=>`<optgroup label="${esc(b)}">${ls.map(l=>`<option value="${esc(l.key)}">${esc(l.floor)}</option>`).join("")}</optgroup>`).join("");
  sheet(`<div><div class="eyebrow">Purchase request</div><h2>Request material</h2><p class="hint" style="margin:4px 0 0">Goes to Management for approval, then Purchase orders it.</p></div>
    <div class="field"><span class="lbl">Material</span><div class="seg big wrap" id="r-mat">${mats.map((m,i)=>`<button type="button" data-m="${esc(m)}" aria-pressed="${i===1||mats.length===1}">${esc(m)}</button>`).join("")}</div></div>
    <div id="r-items"></div>
    <div class="grid2"><div class="field"><label for="r-line">For which floor</label><select id="r-line">${lineOpts}</select></div>
      <div class="field"><label for="r-wing">Wing</label><select id="r-wing"></select></div></div>
    <p class="hint" id="r-bal" style="margin:0"></p>
    <div class="grid2"><div class="field"><label for="r-el">Where exactly (optional)</label><input id="r-el" maxlength="120" placeholder="e.g. columns, slab, lift wall"></div>
      <div class="field"><label for="r-need">Needed by</label><input type="date" id="r-need" min="${todayIso()}"></div></div>
    <div class="field"><label for="r-note">Note (optional)</label><input id="r-note" maxlength="300"></div>
    <div class="err" id="r-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="r-save">Send for approval</button></div>`);
  const cur=()=>($("#r-mat [aria-pressed=true]")||{}).dataset?.m||mats[0];
  const drawItems=()=>{const m=cur(),M=D.materials[m];
    $("#r-items").innerHTML=M.specs?`<div class="field"><span class="lbl">${m==="RMC"?"Grade":m==="Steel"?"Bar size":m==="Cement"?"Cement type":"Type of work"}: enter the quantity for each one you need (${esc(M.unit)})</span><div class="specgrid">${M.specs.map(sp=>`<label><span>${esc(sp)}</span><input type="number" min="0" step="any" inputmode="decimal" data-spec="${esc(sp)}" placeholder="0"></label>`).join("")}</div></div>${M.units?`<div class="field"><label for="r-unit">Unit</label><select id="r-unit">${M.units.map(u=>`<option>${esc(u)}</option>`).join("")}</select></div>`:""}`
      :`<div class="grid2"><div class="field"><label for="r-desc">What is needed</label><input id="r-desc" maxlength="80" placeholder="e.g. Shuttering plywood 12 mm"></div><div class="field"><label for="r-qty">Quantity</label><input id="r-qty" type="number" min="0" step="any" inputmode="decimal"></div></div><div class="field"><label for="r-unit">Unit</label><select id="r-unit">${(M.units||[M.unit]).map(u=>`<option>${esc(u)}</option>`).join("")}</select></div>`;
    showBal();};
  const drawWing=()=>{const l=D.budget.lines.find(x=>x.key===$("#r-line").value);const ws=(D.wings[l?l.building:""]||["—"]);$("#r-wing").innerHTML=ws.map(x=>`<option>${esc(x)}</option>`).join("");showBal();};
  const showBal=()=>{const b=poBalance($("#r-line").value,cur()),u=D.materials[cur()].unit;$("#r-bal").textContent=b?`BOQ balance on this floor: ${fmtQty(Math.max(0,b.left))} ${u} of ${fmtQty(b.budget)} ${u}${b.left<=0?". This floor's budget is used up; Management will see that.":"."}`:"";};
  $$("#r-mat [data-m]").forEach(b=>b.onclick=()=>{$$("#r-mat [data-m]").forEach(x=>x.setAttribute("aria-pressed",x===b));drawItems();});
  $("#r-line").onchange=drawWing;
  drawItems();drawWing();
  $("#sheetForm").onsubmit=async e=>{
    e.preventDefault();const err=$("#r-err");err.textContent="";
    const m=cur(),M=D.materials[m];let items;
    if(M.specs){items=$$("#r-items [data-spec]").map(i=>({spec:i.dataset.spec,qty:parseFloat(i.value)})).filter(x=>x.qty>0);if(!items.length){err.textContent="Enter the quantity for at least one size or grade.";return;}}
    else{const sp=$("#r-desc").value.trim(),q=parseFloat($("#r-qty").value);if(!sp){err.textContent="Write what is needed.";return;}if(!(q>0)){err.textContent="Enter the quantity.";return;}items=[{spec:sp,qty:q}];}
    const data={material:m,items,spec:items[0].spec,qty:items[0].qty,unit:$("#r-unit")?$("#r-unit").value:M.unit,line:$("#r-line").value,wing:$("#r-wing").value,element:$("#r-el").value.trim(),neededBy:$("#r-need").value,note:$("#r-note").value.trim()};
    const btn=$("#r-save");btn.disabled=true;btn.textContent="Sending…";
    try{const r=await poApi("POST",{op:"request",data});closeOverlay();toast(`${r.doc.no} sent to Management for approval${r.doc.budgetAtRequest&&r.doc.budgetAtRequest.over?" (over the floor budget)":""}`);poLoad(true).catch(()=>{});}
    catch(e2){btn.disabled=false;btn.textContent="Send for approval";err.textContent=e2.code==="unavailable"?"No connection. Your entries are still here; try again when the signal is back.":e2.message;}
  };
}

// "Material came in": pick the delivery from the orders Purchase placed; anything else is logged the old way.
function openArrived(){
  if(!PO.data&&!PO.off){poLoad().then(openArrived,()=>openMaterial("in"));return;}
  const exp=poExpected();
  if(!exp.length)return openMaterial("in");
  sheet(`<div><div class="eyebrow">Materials</div><h2>Which delivery came in?</h2></div>
    <ul class="dlist">${exp.map(o=>`<li><button type="button" data-prcv="${esc(o.id)}"><span><b>${esc(o.material)} ${esc(o.spec)}</b><small>${esc(o.no)} · ${fmtQty(o.order.qty)} ${esc(o.unit)} from ${esc(o.order.vendor||"vendor")}</small></span><em>This one</em></button></li>`).join("")}
      <li><button type="button" data-newmat="in"><span><b>Something else</b><small>Not on a purchase order (log it with its challan)</small></span><em>Log</em></button></li></ul>
    <div class="actions"><button type="button" class="btn" data-close>Cancel</button></div>`);
}

function openReceive(id){
  const o=poOrders().find(x=>x.id===id);if(!o||o.status!=="ordered"){toast("That delivery is no longer waiting. Refreshing…");poLoad(true).catch(()=>{});return;}
  const its=poItems(o),ord=sp=>(((o.order.items||[]).find(x=>x.spec===sp))||{}).qty??(its.length===1?o.order.qty:0);
  const canRead=!!(PO.data.can&&PO.data.can.readChallan);
  let photo="",read=null;
  sheet(`<div><div class="eyebrow">${esc(o.no)} · from ${esc(o.order.vendor||"vendor")}</div><h2>${esc(o.material)} received</h2><p class="hint" style="margin:4px 0 0">${canRead?"Take a photo of the challan. The ERP reads it and fills the form; check each figure before saving.":"Take a photo of the challan, then fill in what came."}</p></div>
    <div class="field"><label class="photobtn" for="c-ph">${icon("materials")}<span id="c-phl">Take photo of challan</span></label><input id="c-ph" type="file" accept="image/*" capture="environment" hidden><img id="c-img" class="phprev" alt="Challan photo" hidden><p class="hint" id="c-read" style="margin:0"></p></div>
    <div class="grid2"><div class="field"><label for="c-no">Challan no.</label><input id="c-no" maxlength="120" autocomplete="off"></div>
      <div class="field"><label for="c-date">Date received</label><input type="date" id="c-date" max="${todayIso()}" value="${todayIso()}"></div></div>
    <div class="field"><span class="lbl">Quantity received (${esc(o.unit)})</span><div class="specgrid">${its.map(it=>`<label><span>${esc(it.spec)}<small>ordered ${fmtQty(ord(it.spec))}</small></span><input type="number" min="0" step="any" inputmode="decimal" data-rspec="${esc(it.spec)}" value="${ord(it.spec)}"></label>`).join("")}</div></div>
    <div class="grid2"><div class="field"><label for="c-veh">Vehicle no. (optional)</label><input id="c-veh" maxlength="30" autocomplete="off"></div>
      <div class="field"><label for="c-note">Note (optional)</label><input id="c-note" maxlength="300" placeholder="e.g. 2 bundles short"></div></div>
    <div class="err" id="c-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="c-save">Save receipt</button></div>`,false);
  const msg=$("#c-read");
  $("#c-ph").onchange=async e=>{const f=e.target.files&&e.target.files[0];if(!f)return;msg.textContent="";
    try{photo=await shrinkPhoto(f);}catch(x){msg.textContent=x.message;return;}
    $("#c-img").src=photo;$("#c-img").hidden=false;$("#c-phl").textContent="Take the photo again";
    if(!canRead)return;
    msg.textContent="Reading the challan…";
    try{const r=await poApi("POST",{op:"read_challan",data:{photo}});read=r.read;fillFromRead(read);}
    catch(x){msg.textContent=(x.message||"Could not read it")+" Fill it in by hand.";}};
  function fillFromRead(r){
    const got=[];
    if(r.challan){$("#c-no").value=r.challan;got.push("challan no.");}
    if(r.date&&r.date<=todayIso()){$("#c-date").value=r.date;got.push("date");}
    if(r.vehicle){$("#c-veh").value=r.vehicle;got.push("vehicle");}
    const kg=u=>/^kg|kilo/i.test(u||""),toUnit=(q,u)=>o.unit==="MT"&&kg(u)?q/1000:q;
    const inputs=$$("[data-rspec]");
    if(r.items.length&&inputs.length===1&&r.items.length===1){inputs[0].value=+toUnit(r.items[0].qty,r.items[0].unit).toFixed(3);got.push("quantity");}
    else for(const inp of inputs){const num=(inp.dataset.rspec.match(/\d+/)||[])[0];const hit=num&&r.items.find(i=>new RegExp(`\\b${num}\\b`).test(i.description));if(hit){inp.value=+toUnit(hit.qty,hit.unit).toFixed(3);got.push(inp.dataset.rspec);}}
    const vend=r.vendor&&o.order.vendor&&!r.vendor.toLowerCase().includes(o.order.vendor.toLowerCase().split(/\s+/)[0])?` The challan says "${r.vendor}", not ${o.order.vendor}: check it is the right delivery.`:"";
    msg.textContent=(got.length?`Filled from the photo: ${got.join(", ")}. Check each figure before saving.`:"Couldn't pick out the figures. Fill them in by hand.")+vend+(r.unclear?` Unclear: ${r.unclear}.`:"");
  }
  $("#sheetForm").onsubmit=async e=>{
    e.preventDefault();const err=$("#c-err");err.textContent="";
    if(!photo){err.textContent="Take a photo of the challan first.";return;}
    const challan=$("#c-no").value.trim(),date=$("#c-date").value;
    if(!challan){err.textContent="Enter the challan number.";return;}
    if(!date||date>todayIso()){err.textContent="Pick the date it came (not in the future).";return;}
    const items=$$("[data-rspec]").map(i=>({spec:i.dataset.rspec,qty:parseFloat(i.value)}));
    if(items.some(x=>!(x.qty>=0))){err.textContent="Enter the quantity received for each line (0 if none came).";return;}
    if(!items.some(x=>x.qty>0)){err.textContent="Enter the quantity that came.";return;}
    const btn=$("#c-save");btn.disabled=true;btn.textContent="Saving…";
    try{await poApi("POST",{op:"receive",id:o.id,data:{items,qty:items[0].qty,challan,date,note:$("#c-note").value.trim(),vehicle:$("#c-veh").value.trim(),photo,read:read?{challan:read.challan,vehicle:read.vehicle}:null}});
      closeOverlay();toast(`${o.no} received. Accounts can now check the bill.`);poLoad(true).catch(()=>{});if(window.siteRefresh)window.siteRefresh();}
    catch(e2){btn.disabled=false;btn.textContent="Save receipt";err.textContent=e2.code==="unavailable"?"No connection. Your entries and photo are still here; try again when the signal is back.":e2.message;}
  };
}

/* ---- quick DPR (Today page) ---- */
// The daily report in a minute (Rafi Sir, 1 Dec 2026): it opens filled from yesterday's report (workers by trade, the
// work per building already ticked); they change what is different and send. Ticking "Casting" for a building asks
// whether its current slab was cast today; Yes marks it cast and opens the pour (grade, m³ of RMC, cubes), which books
// the RMC as used. Today's report, once sent, opens here again to be updated as work moves.
const STEP_CHIPS={shuttering:["Column shuttering","Beam bottom & slab shuttering","Lift column shuttering","De-shuttering"],reinforcement:["Steel cutting & bending","Column steel binding","Beam steel binding","Slab steel binding"],mep:["MEP sleeves & conduits"],prepour:["Platform making for casting"],concreting:[]};
const COMMON_CHIPS=["Dewatering","Curing","Material shifting","Housekeeping","Chipping","Tie-rod hole filling"];
const SITE_CHIPS=["Steel cutting & bending","Material shifting","Housekeeping","Retaining wall work","Tower crane maintenance","Dewatering"];
const splitWork=t=>String(t||"").replace(/^\s*work\s*[:\-*]*\s*/i,"").split(/\s*(?:\d+\s*\)|\n|;)\s*/).map(x=>x.replace(/^[\s*\-•]+|[\s*.,]+$/g,"").trim()).filter(x=>x&&x.length>2).map(x=>x.length>90?x.slice(0,90):x);
function prevDpr(date){const ds=Object.keys(S.dpr).filter(d=>d<date&&getDpr(d)).sort();return ds.length?getDpr(ds[ds.length-1]):null;}
function openQuickDpr(){
  const date=todayIso(),cur=getDpr(date),base=cur||prevDpr(date)||{};
  const cs=S.towers.map(compute);
  const areas=[...cs.map(c=>({k:c.t.key,n:c.t.name,c})),{k:"site",n:L("Site-wide"),c:null}];
  const had={};for(const w of base.work||[]){const k=w.tag==="sale"?"a":w.tag;(had[k]=had[k]||[]).push(...splitWork(w.text));}
  const trades=[...new Set([...(base.labour||[]).map(l=>l.trade).filter(t=>t&&t!=="All workers"),...DEFAULT_TRADES])];
  const cnt=t=>((base.labour||[]).find(l=>l.trade===t)||{}).count||"";
  const onlyTotal=(base.labour||[]).length===1&&base.labour[0].trade==="All workers";
  const chipsFor=a=>{const st=a.c&&a.c.cur?(STAGES[Math.max(stageIdx(a.c.cur.p),0)]||{}).k:null;
    const sugg=a.k==="site"?SITE_CHIPS:[...(STEP_CHIPS[st]||[]),...COMMON_CHIPS];
    const prev=had[a.k]||[], list=[...new Set([...prev,...sugg])];
    const canCast=a.c&&a.c.cur&&a.c.cur.status!=="cast";
    return list.map(x=>`<button type="button" class="wchip" data-wk="${esc(a.k)}" data-v="${esc(x)}" aria-pressed="${prev.includes(x)}">${esc(L(x))}</button>`).join("")+(canCast?`<button type="button" class="wchip cast" data-wk="${esc(a.k)}" data-v="Casting" data-cast="${esc(a.c.cur.id)}" aria-pressed="false">${esc(L("Casting"))} · ${esc(a.c.cur.name.replace(/ \((A|B)-Wing\)/,""))}</button>`:"");};
  const wth=(base.weather||"Clear").replace(" — work stopped","");
  sheet(`<div><div class="eyebrow">${wd(date)} ${fmt(date)}</div><h2>${L("Today's report")}</h2><p class="hint" style="margin:4px 0 0">${cur?L("Today's report is already sent. Change anything and save again."):base.date?L("Filled from yesterday's report. Change only what is different, then send."):""}</p></div>
    <div class="field"><span class="lbl">${L("Weather")}</span><div class="seg big" id="q-w">${WEATHER.map(x=>{const v=x.replace(" — work stopped","");return `<button type="button" data-w="${esc(x)}" aria-pressed="${v===wth}">${esc(L(v))}</button>`;}).join("")}</div></div>
    <div class="field"><span class="lbl">${L("Workers on site")}</span>${onlyTotal?`<div class="trades"><label>${L("All workers")}<input type="number" min="0" inputmode="numeric" data-trade="All workers" value="${esc(base.labour[0].count||"")}"></label></div>`:`<div class="trades">${trades.map(t=>`<label>${esc(L(t))}<input type="number" min="0" inputmode="numeric" data-trade="${esc(t)}" value="${esc(cnt(t))}" placeholder="0"></label>`).join("")}<div class="tot"><span>${L("Total")}</span><span id="q-tot">0</span></div></div>`}</div>
    <div class="field"><span class="lbl">${L("Work done today")}</span><p class="hint" style="margin:0 0 6px">${L("Tap the work that happened. Yesterday's work is already ticked.")}</p>
      ${areas.map(a=>`<div class="warea" style="--wc:${a.c?tcol(a.k):"var(--muted)"}"><h4>${esc(a.n)}${a.c&&a.c.cur?` <span class="hint" style="font-weight:500">· ${esc(a.c.cur.name)}</span>`:""}</h4><div class="wchips">${chipsFor(a)}</div></div>`).join("")}</div>
    <div class="field"><label for="q-work">${L("Other work (one per line)")}</label><textarea id="q-work" rows="2"></textarea>${micRow("q-work")}</div>
    <div class="field"><label for="q-iss">${L("Any problem today? (optional)")}</label><textarea id="q-iss" rows="2">${esc(cur?cur.issues||"":"")}</textarea></div>
    <div class="err" id="q-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn ghost" id="q-full">${L("Detailed form")}</button><button type="button" class="btn" data-close>${L("Cancel")}</button><button class="btn primary" id="q-save">${cur?L("Save report"):L("Send report")}</button></div>`);
  const tot=()=>{const n=$$("[data-trade]").reduce((x,i)=>x+(parseInt(i.value,10)||0),0);if($("#q-tot"))$("#q-tot").textContent=n;return n;};
  $$("[data-trade]").forEach(i=>i.oninput=tot);tot();
  $$("#q-w [data-w]").forEach(b=>b.onclick=()=>$$("#q-w [data-w]").forEach(x=>x.setAttribute("aria-pressed",x===b)));
  $$(".wchip").forEach(b=>b.onclick=()=>b.setAttribute("aria-pressed",b.getAttribute("aria-pressed")!=="true"));
  wireMic("q-work");
  $("#q-full").onclick=()=>{closeOverlay();openDpr(date);};
  $("#sheetForm").onsubmit=async e=>{
    e.preventDefault();const err=$("#q-err");err.textContent="";
    const labour=$$("[data-trade]").map(i=>({trade:i.dataset.trade,count:parseInt(i.value,10)||0})).filter(l=>l.count>0), n=labour.reduce((x,l)=>x+l.count,0);
    const wk=$$(".wchip[aria-pressed=true]").map(b=>({tag:b.dataset.wk,text:b.dataset.v}));
    $("#q-work").value.split("\n").map(x=>x.trim()).filter(Boolean).forEach(text=>wk.push({tag:"site",text}));
    if(!n&&!wk.length){err.textContent=L("Enter the number of workers or tick at least one piece of work.");return;}
    const casts=$$(".wchip[data-cast][aria-pressed=true]").map(b=>b.dataset.cast);
    const now=new Date().toISOString(), latest=getDpr(date);
    const doc={...(latest||{}),date,contractor:S.towers[0].contractor,weather:($("#q-w [aria-pressed=true]")||{}).dataset?.w||"",labour,total:n,work:wk,
      issues:$("#q-iss").value.trim(),safety:(latest||{}).safety||"",tomorrow:(latest||{}).tomorrow||"",submittedBy:(latest||{}).submittedBy||S.me,submittedAt:(latest||{}).submittedAt||now,updatedBy:S.me,updatedAt:now};
    const btn=$("#q-save");btn.disabled=true;btn.textContent=L("Sending…");
    try{await S.db.doc("dpr/"+date).set(doc);closeOverlay();toast(L("Today's report sent"));
      if(casts.length){const id=casts[0];const p=S.progress[id]||{};if(p.status!=="cast")setTimeout(()=>openQuickStage(id,"cast"),250);if(casts.length>1)toast(`Also mark ${casts.slice(1).map(x=>(findSlab(x)||{}).t?.name).join(", ")} cast on Slab work.`);}}
    catch(e2){if(denied(e2))return;btn.disabled=false;btn.textContent=cur?L("Save report"):L("Send report");err.textContent=saveErr(e2);}
  };
}

/* ---- quick slab stage (Today page) ---- */
function openQuickStage(id,stage){
  const f=findSlab(id);if(!f)return;const {t,s}=f;
  const p=S.progress[id]||{},si=STAGES.findIndex(x=>x.k===stage),cast=stage==="cast",started=!!p.actualStart||stageIdx(p)>=0;
  const T=todayIso();
  sheet(`<div><div class="eyebrow">${esc(t.name)} · ${esc(s.name)}</div><h2>${cast?L("Slab cast"):esc(L(STAGES[si].n))}</h2></div>
    ${started?"":`<div class="field"><label for="qs-start">${L("When did work on this slab start?")}</label><input type="date" id="qs-start" max="${T}" value="${esc(s.planStart&&s.planStart<T?s.planStart:T)}"><span class="hint">Planned start ${fmt(s.planStart)}</span></div>`}
    <div class="field"><label for="qs-date">${cast?L("Date the slab was cast"):L("Date this stage was reached")}</label><input type="date" id="qs-date" max="${T}" value="${T}"></div>
    ${cast?`<p class="hint" style="margin:0">Next you can record the pour: grade, quantity and cube samples.</p>${payStage(t,s)?`<p class="hint" style="margin:0;color:var(--ok);font-weight:600">This slab is a payment stage (${esc(payStage(t,s))}). Head CRM will be told to get the architect's certificate and raise the demands.</p>`:""}`:""}
    <div class="err" id="qs-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn" data-close>${L("Cancel")}</button><button class="btn primary" id="qs-save">${L("Save")}</button></div>`);
  $("#sheetForm").onsubmit=async e=>{
    e.preventDefault();const err=$("#qs-err");err.textContent="";
    const dt=$("#qs-date").value,st=started?p.actualStart:($("#qs-start").value||dt);
    if(!dt||dt>T||(st&&st>T)){err.textContent="Dates can't be in the future.";return;}
    if(st&&dt<st){err.textContent="This date is before the start date.";return;}
    const now=new Date().toISOString();
    const doc={...p,status:cast?"cast":"progress",stage,actualStart:st||dt,actualEnd:cast?dt:null,
      stageLog:[...(p.stageLog||[]),{stage,date:dt,by:S.me}].slice(-20),updatedBy:S.me,updatedAt:now};
    const btn=$("#qs-save");btn.disabled=true;btn.textContent="Saving…";
    try{await S.db.doc("progress/"+id).set(doc);closeOverlay();toast(`${s.name}: ${cast?"cast":STAGES[si].n}`);if(cast&&canW())openPour({tower:t.key,slab:id,date:dt});}
    catch(e2){if(denied(e2))return;btn.disabled=false;btn.textContent="Save";err.textContent=saveErr(e2);}
  };
}



/* ---- speak instead of typing (the phone's own speech recognition; Hindi is turned into English when switched on) ---- */
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
function micRow(id){return SR?`<div class="microw"><button type="button" class="micbtn" data-mic="${id}" data-lang="en-IN">🎤 Speak in English</button><button type="button" class="micbtn" data-mic="${id}" data-lang="hi-IN">🎤 हिंदी में बोलें</button><button type="button" class="micbtn" data-mic="${id}" data-lang="mr-IN">🎤 मराठीत बोला</button><span class="hint" id="${id}-mic"></span></div>`:"";}
function wireMic(id){
  if(!SR)return;
  $$(`[data-mic="${id}"]`).forEach(b=>b.onclick=()=>{
    const ta=$("#"+id),msg=$("#"+id+"-mic"),hindi=b.dataset.lang==="hi-IN"||b.dataset.lang==="mr-IN";
    const rec=new SR();rec.lang=b.dataset.lang;rec.interimResults=false;rec.continuous=false;
    msg.textContent="Listening… speak now";b.disabled=true;
    rec.onresult=async e=>{const said=[...e.results].map(r=>r[0].transcript).join(" ").trim();if(!said)return;
      let text=said;
      if(hindi){msg.textContent="Writing it in English…";
        try{const r=await fetch("/api/site",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({op:"translate",text:said})});const j=await r.json();if(r.ok&&j.text)text=j.text;else msg.textContent="Kept in Hindi (translation is not switched on).";}catch(x){msg.textContent="Kept in Hindi (no connection).";}}
      ta.value=(ta.value.trim()?ta.value.trim()+"\n":"")+text;ta.dispatchEvent(new Event("input"));
      if(!/Kept/.test(msg.textContent))msg.textContent="Added. Check it, then speak again for more.";};
    rec.onerror=e=>{msg.textContent=e.error==="not-allowed"?"Allow the microphone for this site to speak.":"Didn't catch that. Try again.";};
    rec.onend=()=>{b.disabled=false;if(msg.textContent==="Listening… speak now")msg.textContent="";};
    try{rec.start();}catch(x){b.disabled=false;msg.textContent="The microphone is busy. Try again.";}
  });
}

/* ================= Pours and cube tests ================= */
// Cube acceptance shown here (simplified from IS 456): 7-day average at least 65% of the grade, 28-day average at least the grade.
const GRADES=["M10","M15","M20","M25","M30","M35","M40","M45","M50","M60"];
const fck=g=>parseInt(String(g).replace(/\D/g,""),10)||0;
const addD=(iso,k)=>n2d(d2n(iso)+k);
function cubeState(p,k){const c=(p.cubes||{})[k]||{},need=k==="d7"?.65*fck(p.grade):fck(p.grade),due=c.due||addD(p.date,k==="d7"?7:28);
  if(c.mpa!=null&&c.mpa!=="")return{due,mpa:+c.mpa,ok:+c.mpa>=need-1e-9,need,done:true};
  return{due,need,done:false,late:due<todayIso(),today:due===todayIso()};}
const poursList=()=>Object.values(S.pours||{}).filter(p=>!p.void).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
function cubesDue(){const out=[];for(const p of poursList())for(const k of["d7","d28"]){const c=cubeState(p,k);if(!c.done&&c.due<=todayIso())out.push({p,k,c});}return out.sort((a,b)=>a.c.due.localeCompare(b.c.due));}
function slabLabel(tk,id){const t=S.towers.find(t=>t.key===tk);const s=t&&t.slabs.find(s=>s.id===id);return `${t?t.name:""}${s?" · "+s.name:""}`;}
function openPour(pre){
  pre=pre||{};const tk=pre.tower||(S.tab!=="all"&&S.tab)||(S.towers[0]||{}).key;
  const slabOpts=k=>{const t=S.towers.find(t=>t.key===k);if(!t)return"";const c=compute(t);return `<option value="">Not a slab (e.g. raft, retaining wall)</option>`+c.rows.map(r=>`<option value="${r.id}" ${(pre.slab?pre.slab===r.id:c.cur&&c.cur.id===r.id)?"selected":""}>${esc(r.name)}</option>`).join("")};
  sheet(`<div><div class="eyebrow">Concrete pour</div><h2>Record the pour</h2><p class="hint" style="margin:4px 0 0">Cube tests at 7 and 28 days come up on the Today page when they are due.</p></div>
    <div class="grid2"><div class="field"><label for="p-date">Date of pour</label><input type="date" id="p-date" max="${todayIso()}" value="${esc(pre.date||todayIso())}"></div>
      <div class="field"><label for="p-grade">Grade</label><select id="p-grade">${GRADES.map(g=>`<option ${g==="M40"?"selected":""}>${g}</option>`).join("")}</select></div></div>
    <div class="grid2"><div class="field"><label for="p-tower">Building</label><select id="p-tower">${S.towers.map(t=>`<option value="${t.key}" ${t.key===tk?"selected":""}>${esc(t.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="p-slab">Slab</label><select id="p-slab">${slabOpts(tk)}</select></div></div>
    <div class="grid2"><div class="field"><label for="p-el">Element</label><select id="p-el">${["Slab & beams","Columns","Shear walls","Columns & walls","Raft / footing","Retaining wall","Other"].map(x=>`<option>${x}</option>`).join("")}</select></div>
      <div class="field"><label for="p-qty">Quantity poured (m³)</label><input type="number" id="p-qty" min="0" step="any" inputmode="decimal"></div></div>
    <div class="grid2"><div class="field"><label for="p-sup">RMC supplier</label><input id="p-sup" maxlength="80"></div>
      <div class="field"><label for="p-ch">Challan nos.</label><input id="p-ch" maxlength="200" placeholder="Separate with commas"></div></div>
    <div class="field"><label for="p-sets">Cube samples taken (sets of 3)</label><input type="number" id="p-sets" min="0" max="50" inputmode="numeric" value="2"></div>
    <div class="err" id="p-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn" data-close>Skip</button><button class="btn primary" id="p-save">Save pour</button></div>`);
  $("#p-tower").onchange=e=>{$("#p-slab").innerHTML=slabOpts(e.target.value);};
  $("#sheetForm").onsubmit=async e=>{
    e.preventDefault();const err=$("#p-err");err.textContent="";
    const date=$("#p-date").value,qty=parseFloat($("#p-qty").value);
    if(!date||date>todayIso()){err.textContent="Pick the date of the pour (not in the future).";return;}
    if(!(qty>0)){err.textContent="Enter the quantity poured in m³.";return;}
    const now=new Date().toISOString();
    const doc={date,grade:$("#p-grade").value,tower:$("#p-tower").value,slab:$("#p-slab").value||null,element:$("#p-el").value,qty,supplier:$("#p-sup").value.trim(),challans:$("#p-ch").value.trim(),
      sets:Math.max(0,parseInt($("#p-sets").value,10)||0),cubes:{d7:{due:addD(date,7)},d28:{due:addD(date,28)}},updatedAt:now};
    const btn=$("#p-save");btn.disabled=true;btn.textContent="Saving…";
    try{await S.db.collection("pours").add(doc);
      // the RMC used goes into the materials log too, so wastage is counted
      await upsertMat(date,uid(),{type:"used",material:"rmc",qty,unit:"m³",spec:doc.grade,tower:doc.tower,slab:doc.slab,note:`Pour: ${doc.element}`,by:S.me,at:now});
      closeOverlay();toast(`Pour saved. Cube tests due ${fmtS(doc.cubes.d7.due)} and ${fmtS(doc.cubes.d28.due)}.`);}
    catch(e2){if(denied(e2))return;btn.disabled=false;btn.textContent="Save pour";err.textContent=saveErr(e2);}
  };
}
function openCube(id,k){
  const p=S.pours[id];if(!p)return;const c=cubeState(p,k),age=k==="d7"?7:28;
  sheet(`<div><div class="eyebrow">${esc(slabLabel(p.tower,p.slab))} · ${esc(p.element||"")}</div><h2>${age}-day cube result</h2><p class="hint" style="margin:4px 0 0">${esc(p.grade)} poured ${fmt(p.date)}. Pass mark: ${fmtQty(c.need)} N/mm² average.</p></div>
    <div class="grid2"><div class="field"><label for="cb-mpa">Average strength (N/mm²)</label><input type="number" id="cb-mpa" min="0" max="120" step="0.1" inputmode="decimal" class="bignum"></div>
      <div class="field"><label for="cb-on">Tested on</label><input type="date" id="cb-on" max="${todayIso()}" value="${todayIso()}"></div></div>
    <div class="field"><label for="cb-lab">Lab / tested by (optional)</label><input id="cb-lab" maxlength="80"></div>
    <div class="err" id="cb-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="cb-save">Save result</button></div>`);
  $("#sheetForm").onsubmit=async e=>{
    e.preventDefault();const err=$("#cb-err"),v=parseFloat($("#cb-mpa").value);
    if(!(v>0)){err.textContent="Enter the average strength of the cubes.";return;}
    const btn=$("#cb-save");btn.disabled=true;
    try{await S.db.doc("pours/"+id).update({cubes:{[k]:{due:c.due,mpa:v,on:$("#cb-on").value,lab:$("#cb-lab").value.trim()}},updatedAt:new Date().toISOString()});closeOverlay();
      toast(v>=c.need?`${age}-day result passed (${v} N/mm²).`:`${age}-day result is below the pass mark. Management will see it.`);}
    catch(e2){if(denied(e2))return;btn.disabled=false;err.textContent=saveErr(e2);}
  };
}
function cubeChip(p,k){const c=cubeState(p,k),age=k==="d7"?"7d":"28d";
  if(c.done)return `<span class="tag ${c.ok?"go":"no"}">${age} ${fmtQty(c.mpa)}${c.ok?" ✓":" ✕"}</span>`;
  return canW()&&c.due<=todayIso()?`<button type="button" class="tag ${c.late?"no":"wait"}" data-cube="${esc(p.id)}:${k}">${age} due ${fmtS(c.due)}</button>`:`<span class="tag">${age} ${fmtS(c.due)}</span>`;}
function vPours(){
  const ps=poursList(),w=canW();
  const fail=ps.filter(p=>["d7","d28"].some(k=>{const c=cubeState(p,k);return c.done&&!c.ok;})).length,due=cubesDue().length,vol=ps.reduce((a,p)=>a+(+p.qty||0),0);
  const rows=ps.map(p=>`<tr><td>${fmt(p.date)}</td><td>${esc(slabLabel(p.tower,p.slab))}<br><span class="muted">${esc(p.element||"")}</span></td><td>${esc(p.grade)}</td><td class="n">${fmtQty(+p.qty||0)}</td><td>${esc(p.supplier||"")}${p.challans?`<br><span class="muted">${esc(p.challans)}</span>`:""}</td><td class="n">${p.sets||0}</td><td>${cubeChip(p,"d7")} ${cubeChip(p,"d28")}</td></tr>`).join("")||`<tr><td colspan="7" class="muted">No pours recorded yet. Marking a slab Cast asks for its pour.</td></tr>`;
  const k=(ic,l,v,sub,tone)=>`<div class="kpi" style="--tone:${tone}"><span class="ic">${icon(ic)}</span><span class="eyebrow">${l}</span><span class="v">${v}</span><span class="s">${sub}</span></div>`;
  return `<section class="kpis">${k("mixer","Pours recorded",ps.length,`${fmtQty(vol)} m³ in total`,"var(--t2)")}${k("cube","Cube tests due",due,"results to enter","var(--t3)")}${k("issues","Below the pass mark",fail,"7-day ≥ 65% of grade · 28-day ≥ grade",fail?"var(--late)":"var(--ok)")}</section>
    <section class="panel"><div class="panel-head"><div><h3>Pour register</h3><p>Every concrete pour with its cube results.</p></div>${w?`<button class="btn primary" data-newpour="1">Record a pour</button>`:""}</div>
    <div class="tablewrap"><table style="min-width:820px"><thead><tr><th>Date</th><th>Where</th><th>Grade</th><th class="n">m³</th><th>Supplier · challans</th><th class="n">Cube sets</th><th>Cube results</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

/* ================= overlays ================= */
function closeOverlay(){$("#overlay").innerHTML="";}
function toast(msg){const t=document.createElement("div");t.className="toast";t.textContent=msg;document.body.appendChild(t);setTimeout(()=>t.remove(),2800);}
// The payment-plan stage a slab completes (the server decides; this is only the hint on the form)
function payStage(t,s){const sl=[...t.slabs].sort((a,b)=>a.seq-b.seq);if(t.key==="rehab")return null;if(/^plinth/i.test(s.name))return"On Completion of Plinth";if(sl[sl.length-1].id===s.id)return"On Completion of Top Slab";const m=String(s.name).match(/^(\d+)(st|nd|rd|th)\s+slab/i);return m&&+m[1]%5===0?`On Completion of ${m[1]}${m[2]} Slab`:null;}
function findSlab(id){for(const t of S.towers){const s=t.slabs.find(s=>s.id===id);if(s)return{t,s};}return null;}
function denied(e){if(e&&e.code==="invalid_argument"){S.canWrite=false;setRole();render();closeOverlay();toast("Your login can't make this change. Ask the Admin if you need it.");return true;}return false;}
function confirmDelete(title,body,run){
  sheet(`<div><div class="eyebrow">Delete</div><h2>${esc(title)}</h2></div><p style="margin:0">${esc(body)}</p><div class="err" id="del-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="del-yes" style="background:var(--late);border-color:var(--late)">Delete</button></div>`);
  $("#sheetForm").onsubmit=async e=>{e.preventDefault();const b=$("#del-yes");b.disabled=true;
    try{await run();closeOverlay();}catch(e2){b.disabled=false;$("#del-err").textContent=e2&&e2.code==="invalid_argument"?"Only the Site Head or Management can delete.":saveErr(e2);}};
}
function saveErr(e){return e&&e.code==="unavailable"?"Couldn't reach the server. Your entries are still in the form; try Save again when the signal is back.":e&&e.code==="quota_exceeded"?"Storage is full. Ask the owner to archive old entries.":"Couldn't save: "+(e&&e.message||"unknown error");}
function sheet(html,wide){$("#overlay").innerHTML=`<div class="scrim" id="scrim"><form class="sheet ${wide?"wide":""}" id="sheetForm" novalidate>${html}</form></div>`;
  $("#scrim").addEventListener("mousedown",e=>{if(e.target.id==="scrim")closeOverlay();});$$("[data-close]").forEach(b=>b.onclick=closeOverlay);}

/* ---- slab stage sheet ---- */
function openSlab(id){
  const f=findSlab(id);if(!f)return;const {t,s}=f;
  const p=S.progress[id]||{};
  let si=stageIdx(p); // -1 not started
  const log=p.stageLog||[];
  const whenOf=k=>{const e=[...log].reverse().find(x=>x.stage===k);return e?fmtS(e.date):""};
  const chk={...(p.checklist||{})};
  const admin=S.canEdit;
  sheet(`<div><div class="eyebrow">${esc(t.name)}</div><h2>${esc(s.name)}</h2>
      <div class="planref" style="margin-top:10px">Plan ${s.planStart?fmt(s.planStart)+" → ":""}${fmt(s.planEnd)}${s.days?` · ${s.days} days`:""}${s.remark?` · ${esc(s.remark)}`:""}</div></div>
    <div class="sect" style="border-top:0;padding-top:0">
      <div class="grid2">
        <div class="field"><label for="ed-start">Start date (actual)</label><input type="date" id="ed-start" max="${todayIso()}" value="${esc(p.actualStart||"")}"><span class="hint">Planned ${fmt(s.planStart)}</span></div>
        <div class="field"><label for="ed-end">End date / cast date (actual)</label><input type="date" id="ed-end" max="${todayIso()}" value="${esc(p.actualEnd||"")}"><span class="hint">Planned ${fmt(s.planEnd)}</span></div>
      </div>
      <p class="hint" style="margin:0">Entering the end date marks this slab as cast.</p>
      ${admin?`<div class="planref" style="display:grid;gap:10px"><b style="color:var(--ink)">Planned dates (Site Head and Management)</b>
        <div class="grid2">
          <div class="field"><label for="bl-start">Planned start</label><input type="date" id="bl-start" value="${esc(s.planStart||"")}"></div>
          <div class="field"><label for="bl-end">Planned end</label><input type="date" id="bl-end" value="${esc(s.planEnd||"")}"></div></div>
        <input type="hidden" id="bl-rem" value="${esc(s.remark||"")}">
        <label class="checks" style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="bl-shift" checked> Move every later slab by the same number of days</label>
        <div><button type="button" class="btn small" id="bl-save">Save planned dates</button></div></div>`:""}
    </div>
    <div class="field"><span class="lbl">Current stage</span>
      <div class="stages" id="stages">${[{k:"none",n:"Not started"},...STAGES].map((x,j)=>`<button type="button" data-si="${j-1}"><i></i>${x.n}<span class="when">${x.k==="none"?"":whenOf(x.k)}</span></button>`).join("")}</div></div>
    <div class="grid2">
      <div class="field"><label for="ed-date">Date of this stage</label><input type="date" id="ed-date" max="${todayIso()}" value="${todayIso()}"></div>
      <div class="field"><label for="ed-hol">Holidays in this cycle (days)</label><input type="number" id="ed-hol" min="0" max="60" inputmode="numeric" value="${esc(p.holidays||0)}"></div>
    </div>
    <div class="grid2" id="pourF">
      <div class="field"><label for="po-rmc">RMC poured (m³)</label><input type="number" id="po-rmc" min="0" step="any" inputmode="decimal" value="${esc((p.pour||{}).rmc||"")}"></div>
      <div class="field"><label for="po-grade">Concrete grade</label><input id="po-grade" placeholder="e.g. M40" value="${esc((p.pour||{}).grade||"")}"></div>
      <div class="field"><label for="po-steel">Steel used (MT)</label><input type="number" id="po-steel" min="0" step="any" inputmode="decimal" value="${esc((p.pour||{}).steel||"")}"></div>
    </div>
    <div class="field" id="chkF"><span class="lbl">Pre-pour checklist</span><div class="checks">${CHECKS.map(c=>`<label><input type="checkbox" data-chk="${c.k}" ${chk[c.k]?"checked":""}>${c.n}</label>`).join("")}</div></div>
    <div class="field"><label for="ed-note">Site note</label><textarea id="ed-note" maxlength="400" placeholder="e.g. Reinforcement 70% done, pour planned Friday">${esc(p.note||"")}</textarea></div>
    <div class="err" id="ed-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="ed-save">Save update</button></div>`);
  const sync=()=>{$$("#stages [data-si]").forEach(b=>{const j=+b.dataset.si;b.setAttribute("aria-pressed",j===si);b.classList.toggle("past",j<si&&j>=0);});
    $("#pourF").hidden=si!==STAGES.length-1;$("#chkF").hidden=si<3;};
  sync();
  $$("#stages [data-si]").forEach(b=>b.onclick=()=>{si=+b.dataset.si;const dt=$("#ed-date").value||todayIso();
    if(si>=0&&!$("#ed-start").value)$("#ed-start").value=dt;
    if(si===STAGES.length-1&&!$("#ed-end").value)$("#ed-end").value=dt;
    if(si<STAGES.length-1)$("#ed-end").value="";if(si<0)$("#ed-start").value="";sync();});
  $("#ed-date").onchange=e=>{if(si===STAGES.length-1)$("#ed-end").value=e.target.value;};
  $("#ed-start").onchange=e=>{if(e.target.value&&si<0){si=0;sync();}};
  $("#ed-end").onchange=e=>{if(e.target.value){si=STAGES.length-1;}else if(si===STAGES.length-1){si=$("#ed-start").value?STAGES.length-2:-1;}sync();};
  $("#sheetForm").onsubmit=async e=>{
    e.preventDefault();const err=$("#ed-err");err.textContent="";
    const today=todayIso(),date=$("#ed-date").value||today,st=$("#ed-start").value||null,en=$("#ed-end").value||null;
    if(en)si=STAGES.length-1;else if(st&&si<0)si=0;
    const status=si<0?"pending":si===STAGES.length-1?"cast":"progress";
    if(date>today||(st&&st>today)||(en&&en>today)){err.textContent="Dates can't be in the future.";return;}
    if(status==="cast"&&!en){err.textContent="Enter the date the slab was cast.";return;}
    if(status==="cast"&&st&&en<st){err.textContent="The cast date is before the start date.";return;}
    $$("[data-chk]").forEach(x=>chk[x.dataset.chk]=x.checked);
    const stage=si<0?null:STAGES[si].k;
    const newLog=[...log];if(stage&&stage!==(p.status==="cast"?"cast":p.stage))newLog.push({stage,date:status==="cast"?en:date,by:S.me});
    const doc={status,stage,stageLog:newLog.slice(-20),actualStart:status==="pending"?null:st,actualEnd:status==="cast"?en:null,holidays:Math.max(0,Math.min(60,parseInt($("#ed-hol").value,10)||0)),checklist:chk,note:$("#ed-note").value.trim(),updatedBy:S.me,updatedAt:new Date().toISOString()};
    const btn=$("#ed-save");btn.disabled=true;btn.textContent="Saving…";
    let pour=null;
    if(status==="cast"){const r=parseFloat($("#po-rmc").value)||0,sq=parseFloat($("#po-steel").value)||0;if(r||sq)pour={rmc:r,steel:sq,grade:$("#po-grade").value.trim(),date:en};}
    if(pour)doc.pour=pour;
    try{await S.db.doc("progress/"+id).set(doc);
      const old=p.pour, now2=new Date().toISOString();
      if(old&&old.date){for(const k of ["rmc","steel"])if(old[k]&&(!pour||!pour[k]||old.date!==pour.date))await upsertMat(old.date,`pour-${id}-${k}`,{void:true});}
      if(pour){if(pour.rmc)await upsertMat(pour.date,`pour-${id}-rmc`,{type:"used",material:"rmc",qty:pour.rmc,unit:"m³",spec:pour.grade,tower:t.key,slab:id,note:"Slab pour",by:S.me,at:now2,void:false});
        if(pour.steel)await upsertMat(pour.date,`pour-${id}-steel`,{type:"used",material:"steel",qty:pour.steel,unit:"MT",spec:"",tower:t.key,slab:id,note:"Slab pour",by:S.me,at:now2,void:false});}
      closeOverlay();const miss=CHECKS.filter(c=>!chk[c.k]).length;toast(status==="cast"&&miss?`${s.name} marked cast · ${miss} pre-pour checks not ticked`:`${s.name} updated`);}
    catch(e2){if(denied(e2))return;btn.disabled=false;btn.textContent="Save update";err.textContent=saveErr(e2);}
  };
  if(admin)$("#bl-save").onclick=async()=>{
    const err=$("#ed-err");err.textContent="";
    const ns=$("#bl-start").value||null,ne=$("#bl-end").value;if(!ne){err.textContent="Enter a planned cast date.";return;}
    if(ns&&ne<ns){err.textContent="Planned cast is before planned start.";return;}
    const delta=d2n(ne)-d2n(s.planEnd||ne);
    const doc=JSON.parse(JSON.stringify(t));
    for(const x of doc.slabs){
      if(x.id===s.id){x.planStart=ns;x.planEnd=ne;x.days=ns?d2n(ne)-d2n(ns):x.days;x.remark=$("#bl-rem").value.trim();}
      else if($("#bl-shift").checked&&delta&&x.seq>s.seq){if(x.planStart)x.planStart=n2d(d2n(x.planStart)+delta);if(x.planEnd)x.planEnd=n2d(d2n(x.planEnd)+delta);}
    }
    doc.revisedAt=new Date().toISOString();doc.revisedBy=S.me;
    try{await S.db.doc("data/plan/towers/"+t.key).set(doc);closeOverlay();toast(delta&&$("#bl-shift")?`Baseline revised · later slabs moved ${delta>0?"+":""}${delta} days`:"Baseline revised");}
    catch(e2){err.textContent=e2&&e2.code==="invalid_argument"?"Only the Site Head or Management can change planned dates.":saveErr(e2);}
  };
}

/* ---- DPR sheet ---- */
async function openDpr(date){
  date=date==="today"?todayIso():date;
  let d=getDpr(date);
  if(!d){try{const snap=await S.db.doc("dpr/"+date).get();if(snap.exists)d=S.dprExtra[date]=snap.data();}catch(e){}}
  const prevKey=Object.keys(S.dpr).filter(k=>k<date).sort().pop(), prev=prevKey?S.dpr[prevKey]:null;
  const labour=d&&d.labour&&d.labour.length?d.labour:(prev&&prev.labour&&prev.labour.length?prev.labour.map(l=>({trade:l.trade,count:"",ph:l.count})):DEFAULT_TRADES.map(t=>({trade:t,count:""})));
  const work=d&&d.work&&d.work.length?d.work:[{text:"",tag:"site"}];
  const cs=S.towers.map(compute);
  const tagOpts=sel=>TAGS().map(([k,n])=>`<option value="${k}" ${k===sel?"selected":""}>${esc(n)}</option>`).join("");
  const lRow=l=>`<div class="line"><input aria-label="Trade" value="${esc(l.trade)}" data-trade><input aria-label="Count" type="number" min="0" inputmode="numeric" value="${esc(l.count)}" ${l.ph!=null?`placeholder="${esc(l.ph)}"`:""} data-count><button type="button" class="x" aria-label="Remove" data-rm>×</button></div>`;
  const wRow=w=>`<div class="line work"><input aria-label="Work item" value="${esc(w.text)}" data-wtext placeholder="e.g. Beam bottom & slab shuttering"><select aria-label="Building" data-wtag>${tagOpts(w.tag)}</select><button type="button" class="x" aria-label="Remove" data-rm>×</button></div>`;
  const slabSel=cs.filter(c=>c.cur).map(c=>{const i=stageIdx(c.cur.p);
    return `<div class="field"><label for="ss-${c.t.key}">${esc(c.t.name)} · ${esc(c.cur.name)}</label><select id="ss-${c.t.key}" data-ss="${c.cur.id}"><option value="">No change (${esc(stageName(c.cur.p))})</option>${STAGES.map((s,j)=>j>i?`<option value="${s.k}">${s.k==="cast"?"Cast on this date":s.n}</option>`:"").join("")}</select></div>`}).join("");
  sheet(`<div><div class="eyebrow">Daily progress report</div><h2>${d?"Edit":"New"} DPR</h2></div>
    <p class="hint" id="dp-draft" style="margin:0" hidden></p>
    <div class="grid2">
      <div class="field"><label for="dp-date">Date</label><input type="date" id="dp-date" max="${todayIso()}" value="${date}" ${d?"disabled":""}></div>
      <div class="field"><label for="dp-con">Contractor</label><input id="dp-con" value="${esc(d?d.contractor:(prev&&prev.contractor)||S.towers[0].contractor)}"></div>
    </div>
    <div class="field"><span class="lbl">Weather</span><div class="seg" id="weather">${WEATHER.map(w=>`<button type="button" data-w="${esc(w)}" aria-pressed="${(d?d.weather:"Clear")===w}">${esc(w)}</button>`).join("")}</div></div>
    <div class="sect"><div class="panel-head"><span class="lbl" style="font:600 13px var(--display);letter-spacing:.05em;text-transform:uppercase;color:var(--muted)">Department labour</span>${!d&&prev?`<span class="hint">Grey numbers are from ${fmtS(prevKey)}</span>`:""}</div>
      <div class="lines" id="labour">${labour.map(lRow).join("")}</div>
      <div><button type="button" class="btn small" id="addTrade">Add trade</button></div>
      <div class="total"><span>Total</span><span id="dp-total" class="num">0 nos</span></div></div>
    <div class="sect"><span class="lbl" style="font:600 13px var(--display);letter-spacing:.05em;text-transform:uppercase;color:var(--muted)">Work done</span>
      <div class="lines" id="work">${work.map(wRow).join("")}</div>
      <div><button type="button" class="btn small" id="addWork">Add work item</button></div></div>
    ${slabSel&&!d?`<div class="sect"><span class="lbl" style="font:600 13px var(--display);letter-spacing:.05em;text-transform:uppercase;color:var(--muted)">Slab stage reached today (optional)</span><div class="grid2">${slabSel}</div></div>`:""}
    <div class="sect">
      <div class="field"><label for="dp-issues">Issues / hindrances</label><textarea id="dp-issues" placeholder="e.g. RMC delayed 3 hours, pour shifted">${esc(d?d.issues:"")}</textarea>${micRow("dp-issues")}</div>
      <div class="field"><label for="dp-safety">Safety</label><textarea id="dp-safety" placeholder="Toolbox talk, PPE, incidents or near misses">${esc(d?d.safety:"")}</textarea></div>
      <div class="field"><label for="dp-tom">Plan for tomorrow</label><textarea id="dp-tom">${esc(d?d.tomorrow:"")}</textarea></div>
    </div>
    <div class="err" id="dp-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="dp-save">${d?"Save changes":"Submit DPR"}</button></div>`,true);
  const tot=()=>{const n=$$("#labour [data-count]").reduce((a,x)=>a+(parseInt(x.value,10)||0),0);$("#dp-total").textContent=n+" nos";return n;};
  tot();
  const bindRm=()=>$$("[data-rm]").forEach(b=>b.onclick=()=>{b.parentElement.remove();tot();saveDraft();});bindRm();
  const dkey="dsDraft:"+date;
  const collect=()=>({contractor:$("#dp-con").value,weather:($("#weather [aria-pressed=true]")||{}).dataset?.w||"",
    labour:$$("#labour .line").map(l=>({trade:l.querySelector("[data-trade]").value,count:l.querySelector("[data-count]").value})),
    work:$$("#work .line").map(l=>({text:l.querySelector("[data-wtext]").value,tag:l.querySelector("[data-wtag]").value})),
    issues:$("#dp-issues").value,safety:$("#dp-safety").value,tomorrow:$("#dp-tom").value,at:Date.now()});
  let dt2;const saveDraft=()=>{if(d)return;clearTimeout(dt2);dt2=setTimeout(()=>{try{localStorage.setItem(dkey,JSON.stringify(collect()));}catch(e){}},400);};
  if(!d){let dr=null;try{dr=JSON.parse(localStorage.getItem(dkey)||"null");}catch(e){}
    if(dr){$("#dp-con").value=dr.contractor||$("#dp-con").value;
      if(dr.weather)$$("#weather [data-w]").forEach(x=>x.setAttribute("aria-pressed",x.dataset.w===dr.weather));
      if(dr.labour&&dr.labour.length)$("#labour").innerHTML=dr.labour.map(lRow).join("");
      if(dr.work&&dr.work.length)$("#work").innerHTML=dr.work.map(wRow).join("");
      $("#dp-issues").value=dr.issues||"";$("#dp-safety").value=dr.safety||"";$("#dp-tom").value=dr.tomorrow||"";
      bindRm();tot();const el=$("#dp-draft");el.hidden=false;el.textContent=`Restored the draft you started at ${new Date(dr.at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}. Nothing was lost.`;}}
  $("#sheetForm").addEventListener("input",saveDraft);$("#sheetForm").addEventListener("click",saveDraft);
  $("#labour").addEventListener("input",tot);
  $("#addTrade").onclick=()=>{$("#labour").insertAdjacentHTML("beforeend",lRow({trade:"",count:""}));bindRm();$("#labour .line:last-child input").focus();};
  $("#addWork").onclick=()=>{$("#work").insertAdjacentHTML("beforeend",wRow({text:"",tag:"site"}));bindRm();$("#work .line:last-child input").focus();};
  $$("#weather [data-w]").forEach(b=>b.onclick=()=>$$("#weather [data-w]").forEach(x=>x.setAttribute("aria-pressed",x===b)));
  wireMic("dp-issues");
  $("#sheetForm").onsubmit=async e=>{
    e.preventDefault();const err=$("#dp-err");err.textContent="";
    const dt=$("#dp-date").value;if(!dt||dt>todayIso()){err.textContent="Pick a date that isn't in the future.";return;}
    if(!d&&getDpr(dt)){err.textContent=`A DPR for ${fmt(dt)} already exists. Open it from the list to edit.`;return;}
    const lab=$$("#labour .line").map(l=>({trade:l.querySelector("[data-trade]").value.trim(),count:parseInt(l.querySelector("[data-count]").value,10)||0})).filter(l=>l.trade);
    const wk=$$("#work .line").map(l=>({text:l.querySelector("[data-wtext]").value.trim(),tag:l.querySelector("[data-wtag]").value})).filter(w=>w.text);
    if(!wk.length&&!lab.some(l=>l.count)){err.textContent="Add the labour count or at least one work item.";return;}
    const now=new Date().toISOString();
    const doc={date:dt,contractor:$("#dp-con").value.trim(),weather:($("#weather [aria-pressed=true]")||{}).dataset?.w||"",labour:lab,total:lab.reduce((a,l)=>a+l.count,0),work:wk,
      issues:$("#dp-issues").value.trim(),safety:$("#dp-safety").value.trim(),tomorrow:$("#dp-tom").value.trim(),
      submittedBy:d?d.submittedBy||S.me:S.me,submittedAt:d?d.submittedAt||now:now,updatedBy:S.me,updatedAt:now};
    const btn=$("#dp-save");btn.disabled=true;btn.textContent="Saving…";
    try{
      await S.db.doc("dpr/"+dt).set(doc);
      for(const sel of $$("[data-ss]")){if(!sel.value)continue;const id=sel.dataset.ss,p=S.progress[id]||{},stage=sel.value,cast=stage==="cast";
        const upd={...p,status:cast?"cast":"progress",stage,actualStart:p.actualStart||dt,actualEnd:cast?dt:null,stageLog:[...(p.stageLog||[]),{stage,date:dt,by:S.me}].slice(-20),updatedBy:S.me,updatedAt:now};
        await S.db.doc("progress/"+id).set(upd);}
      try{localStorage.removeItem(dkey);}catch(e){}
      closeOverlay();S.dprDate=dt;if(S.view!=="dpr")location.hash="dpr";else render();toast(`DPR for ${fmtS(dt)} saved`);
    }catch(e2){if(denied(e2))return;btn.disabled=false;btn.textContent=d?"Save changes":"Submit DPR";err.textContent=saveErr(e2);}
  };
}

/* ---- hindrance sheet ---- */
function openHindrance(){
  const cs=S.towers.map(compute), tk=(S.tab!=="all"&&S.tab)||cs[0].t.key;
  const opts=k=>{const c=cs.find(c=>c.t.key===k);return c.rows.map(r=>`<option value="${r.id}" ${c.cur&&c.cur.id===r.id?"selected":""}>${esc(r.name)}</option>`).join("")};
  sheet(`<div><div class="eyebrow">Hindrance register</div><h2>Log a hindrance</h2></div>
    <div class="grid2">
      <div class="field"><label for="h-tower">Building</label><select id="h-tower">${S.towers.map(t=>`<option value="${t.key}" ${t.key===tk?"selected":""}>${esc(t.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="h-slab">Slab affected</label><select id="h-slab">${opts(tk)}</select></div></div>
    <div class="field"><label for="h-cat">Cause</label><select id="h-cat">${HCATS.map(c=>`<option>${c}</option>`).join("")}</select></div>
    <div class="grid2">
      <div class="field"><label for="h-from">From</label><input type="date" id="h-from" max="${todayIso()}" value="${todayIso()}"></div>
      <div class="field"><label for="h-days">Days lost (estimate)</label><input type="number" id="h-days" min="0" max="365" inputmode="numeric" value="0"></div></div>
    <div class="field"><label for="h-desc">What happened</label><textarea id="h-desc" maxlength="600" placeholder="e.g. RMC plant shut, pour moved from Tue to Thu"></textarea>${micRow("h-desc")}</div>
    <div class="field"><label class="photobtn" for="h-ph">${icon("issues")}<span id="h-phl">Add a photo (optional)</span></label><input id="h-ph" type="file" accept="image/*" capture="environment" hidden><img id="h-img" class="phprev" alt="Photo" hidden></div>
    <div class="err" id="h-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="h-save">Log hindrance</button></div>`);
  $("#h-tower").onchange=e=>{$("#h-slab").innerHTML=opts(e.target.value);};
  wireMic("h-desc");
  let hphoto="";
  $("#h-ph").onchange=async e=>{const f=e.target.files&&e.target.files[0];if(!f)return;try{hphoto=await shrinkPhoto(f,1280,.68);$("#h-img").src=hphoto;$("#h-img").hidden=false;$("#h-phl").textContent="Take the photo again";}catch(x){$("#h-err").textContent=x.message;}};
  $("#sheetForm").onsubmit=async e=>{
    e.preventDefault();const err=$("#h-err");err.textContent="";
    const desc=$("#h-desc").value.trim(),from=$("#h-from").value;
    if(!from){err.textContent="Enter the date the hindrance started.";return;}
    if(!desc){err.textContent="Add a short description so management knows what happened.";return;}
    const now=new Date().toISOString();
    const doc={tower:$("#h-tower").value,slab:$("#h-slab").value,category:$("#h-cat").value,from,daysLost:Math.max(0,parseInt($("#h-days").value,10)||0),description:desc,status:"open",createdBy:S.me,createdAt:now,updatedAt:now};
    if(hphoto)doc.photo=hphoto;
    const btn=$("#h-save");btn.disabled=true;btn.textContent="Saving…";
    try{await S.db.collection("hindrances").add(doc);closeOverlay();toast("Hindrance logged");}
    catch(e2){if(denied(e2))return;btn.disabled=false;btn.textContent="Log hindrance";err.textContent=saveErr(e2);}
  };
}
async function resolveH(id,btn){
  btn.disabled=true;const now=new Date().toISOString();
  try{await S.db.doc("hindrances/"+id).update({status:"resolved",resolvedOn:todayIso(),resolvedAt:now,resolvedBy:S.me,updatedAt:now});toast("Marked resolved");}
  catch(e){if(!denied(e)){btn.disabled=false;toast("Couldn't update. Try again.");}}
}

/* ---- material sheet ---- */
async function upsertMat(date,id,item){const ref=S.db.doc("materials/"+date);const snap=await ref.get();
  if(snap.exists)await ref.update({items:{[id]:item}});else await ref.set({date,items:{[id]:item}});}
function openMaterial(type){
  const used=type==="used";
  const tagOpts=TAGS().map(([k,n])=>`<option value="${k}" ${k===S.tab?"selected":""}>${esc(n)}</option>`).join("");
  const slabOpts=k=>{const t=S.towers.find(t=>t.key===k);if(!t)return`<option value="">—</option>`;const c=compute(t);return `<option value="">Not for a specific slab</option>`+c.rows.map(r=>`<option value="${r.id}" ${c.cur&&c.cur.id===r.id?"selected":""}>${esc(r.name)}</option>`).join("")};
  sheet(`<div><div class="eyebrow">Materials</div><h2>${used?"Log consumption":"Log receipt"}</h2><p class="hint" style="margin:4px 0 0">${used?"Quantity used or issued to a building, e.g. steel issued for a slab or RMC poured.":"A delivery received on site, with its challan."}</p></div>
    <div class="grid2">
      <div class="field"><label for="m-date">Date</label><input type="date" id="m-date" max="${todayIso()}" value="${todayIso()}"></div>
      <div class="field"><label for="m-mat">Material</label><select id="m-mat">${MATS.map(m=>`<option value="${m.k}" ${m.k==="steel"?"selected":""}>${m.n}${m.u?` (${m.u})`:""}</option>`).join("")}</select></div></div>
    <div class="grid2">
      <div class="field"><label for="m-qty">Quantity ${used?"used":"received"}</label><input type="number" id="m-qty" min="0" step="any" inputmode="decimal"></div>
      <div class="field"><label for="m-unit">Unit</label><input id="m-unit" value="MT"></div></div>
    <div class="field"><label for="m-spec" id="m-spec-l">Grade / spec</label><input id="m-spec" placeholder="e.g. Fe550D 16mm, M40, OPC 53"></div>
    <div class="grid2">
      <div class="field"><label for="m-for">${used?"Used in":"For"}</label><select id="m-for">${tagOpts}</select></div>
      ${used?`<div class="field"><label for="m-slab">Slab</label><select id="m-slab">${slabOpts(S.tab==="all"?(S.towers[0]||{}).key:S.tab)}</select></div>`:`<div class="field"><label for="m-sup">Supplier</label><input id="m-sup"></div>`}</div>
    ${used?`<div class="grid2"><div class="field"><label for="m-theo">Design / BBS qty (optional)</label><input type="number" id="m-theo" min="0" step="any" inputmode="decimal"></div><div class="field"><label for="m-note">Note</label><input id="m-note"></div></div><p class="hint" style="margin:0">Add the BBS or drawing quantity to track wastage.</p>`
      :`<div class="field"><label for="m-ch">Challan / docket no.</label><input id="m-ch"></div>`}
    <div class="err" id="m-err" role="alert"></div>
    <div class="actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="m-save">${used?"Log consumption":"Log receipt"}</button></div>`);
  $("#m-mat").onchange=e=>{const m=MATS.find(x=>x.k===e.target.value);$("#m-unit").value=m.u;$("#m-spec-l").textContent=m.k==="other"?"Material name":"Grade / spec";};
  if(used)$("#m-for").onchange=e=>{$("#m-slab").innerHTML=slabOpts(e.target.value);};
  $("#sheetForm").onsubmit=async e=>{
    e.preventDefault();const err=$("#m-err");err.textContent="";
    const date=$("#m-date").value,qty=parseFloat($("#m-qty").value),mat=$("#m-mat").value;
    if(!date||date>todayIso()){err.textContent="Pick a date that isn't in the future.";return;}
    if(!(qty>0)){err.textContent=`Enter the quantity ${used?"used":"received"}.`;return;}
    if(mat==="other"&&!$("#m-spec").value.trim()){err.textContent="Name the material.";return;}
    const item={type:used?"used":"in",material:mat,qty,unit:$("#m-unit").value.trim(),spec:$("#m-spec").value.trim(),tower:$("#m-for").value,by:S.me,at:new Date().toISOString()};
    if(used){item.slab=$("#m-slab").value||null;const th=parseFloat($("#m-theo").value);if(th>0)item.theo=th;item.note=$("#m-note").value.trim();}
    else{item.supplier=$("#m-sup").value.trim();item.challan=$("#m-ch").value.trim();}
    const btn=$("#m-save");btn.disabled=true;btn.textContent="Saving…";
    try{await upsertMat(date,uid(),item);closeOverlay();toast(used?"Consumption logged":"Receipt logged");}
    catch(e2){if(denied(e2))return;btn.disabled=false;btn.textContent=used?"Log consumption":"Log receipt";err.textContent=saveErr(e2);}
  };
}

async function voidMat(key,btn){const [date,id]=key.split("|");btn.disabled=true;
  try{await S.db.doc("materials/"+date).update({items:{[id]:{void:true,voidBy:S.me,voidAt:new Date().toISOString()}}});toast("Removed");}
  catch(e){if(!denied(e)){btn.disabled=false;toast("Couldn't remove. Try again.");}}}

/* ---- works cell ---- */
function cycleCell(key){
  const [fid,act]=key.split("|");const k=S.worksTab;
  const cur=(worksCells(k)[fid]||{})[act]||"";
  const next=cur===""||cur==="none"?"wip":cur==="wip"?"done":"none";
  S.worksPending[k]=S.worksPending[k]||{};S.worksPending[k][fid]={...(S.worksPending[k][fid]||{}),[act]:next,[act+"_d"]:next==="done"?todayIso():""};
  const b=document.querySelector(`[data-cell="${key}"]`);if(b){b.className="cell "+(next==="done"?"done":next==="wip"?"wip":"");b.textContent=next==="done"?"Done":next==="wip"?"On":"·";}
  clearTimeout(S.worksTimer[k]);S.worksTimer[k]=setTimeout(()=>flushWorks(k),700);
}
async function flushWorks(k){
  const pend=S.worksPending[k];if(!pend||S.worksBusy)return;S.worksBusy=true;
  const body={cells:pend,updatedBy:S.me,updatedAt:new Date().toISOString()};
  try{if(S.works[k])await S.db.doc("works/"+k).update(body);else await S.db.doc("works/"+k).set(body);
    if(S.worksPending[k]===pend)delete S.worksPending[k];}
  catch(e){if(!denied(e))toast("Couldn't save floor updates. They'll retry.");setTimeout(()=>flushWorks(k),4000);}
  finally{S.worksBusy=false;render();}
}

/* ================= events ================= */
document.addEventListener("click",e=>{
  const lg=e.target.closest("[data-lang-set]");if(lg){LANG=lg.dataset.langSet;try{localStorage.setItem("dsSiteLang",LANG);}catch(x){}render();return;}
  const fl=e.target.closest("[data-stk]");if(fl){const id=fl.dataset.stk;if(canW())openSlab(id);else{const f=findSlab(id);const el=$("#stkInfo");if(f&&el)el.textContent=fl.getAttribute("aria-label");}return;}
  const t=e.target.closest("[data-edit],[data-tab],[data-wtab],[data-filter],[data-newh],[data-resolve],[data-dpr],[data-day],[data-deldpr],[data-delh],[data-newmat],[data-voidmat],[data-cell],[data-matf],[data-matk],[data-rp],[data-rpcopy],[data-rpcsv],[data-qdpr],[data-qstage],[data-showall],[data-preq],[data-prec],[data-prcv],[data-newpour],[data-cube]");if(!t)return;
  const ds=t.dataset;
  if(ds.newpour)openPour();
  else if(ds.cube){const [id,k]=ds.cube.split(":");openCube(id,k);}
  else if(ds.preq)openRequest();
  else if(ds.prec)openArrived();
  else if(ds.prcv)openReceive(ds.prcv);
  else if(ds.qdpr)openQuickDpr();
  else if(ds.qstage){const [id,st]=ds.qstage.split(":");openQuickStage(id,st);}
  else if(ds.showall){e.preventDefault();SHOW_ALL=true;try{localStorage.setItem("dsSiteFull","1");}catch(x){}location.hash="overview";render();}
  else if(ds.edit)openSlab(ds.edit);
  else if(ds.tab){S.tab=ds.tab;render();}
  else if(ds.wtab){S.worksTab=ds.wtab;render();}
  else if(ds.filter){S.filter=ds.filter;render();}
  else if(ds.newh)openHindrance();
  else if(ds.resolve)resolveH(ds.resolve,t);
  else if(ds.dpr)openDpr(ds.dpr);
  else if(ds.day){S.dprDate=ds.day;if(!getDpr(ds.day))loadDpr(ds.day);render();renderDprBy();}
  else if(ds.deldpr)confirmDelete(`Delete the DPR for ${fmt(ds.deldpr)}?`,"The report is removed for everyone and can't be recovered.",async()=>{await S.db.doc("dpr/"+ds.deldpr).delete();delete S.dprExtra[ds.deldpr];toast("DPR deleted");});
  else if(ds.delh){const h=S.hind.find(x=>x.id===ds.delh);confirmDelete("Delete this hindrance?",`${h?h.category:"This entry"} is removed from the register and reports for everyone.`,async()=>{await S.db.doc("hindrances/"+ds.delh).delete();toast("Hindrance deleted");});}
  else if(ds.newmat){e.preventDefault();openMaterial(ds.newmat);}
  else if(ds.matf){S.matFilter=ds.matf;render();}
  else if(ds.matk){S.matKind=ds.matk;render();}
  else if(ds.rp){S.rep={...(S.rep||{}),p:ds.rp};render();}
  else if(ds.rpcopy){const txt=reportText(buildReport());navigator.clipboard.writeText(txt).then(()=>toast("Report copied. Paste it into an email or message."),()=>{sheet(`<div><h2>Copy report</h2></div><textarea style="min-height:300px;width:100%" id="cp">${esc(txt)}</textarea><div class="actions"><button type="button" class="btn primary" data-close>Done</button></div>`,true);$("#cp").select();});}
  else if(ds.rpcsv){const R=buildReport();S.dl.save({filename:`Dream Signature report ${n2d(R.a)} to ${n2d(R.b)}.csv`,data:"\ufeff"+reportCsv(R)}).then(()=>toast("Report downloaded"),e=>{if(e&&e.code!=="declined")toast("Download isn't available here. Use Copy summary instead.");});}
  else if(ds.voidmat)voidMat(ds.voidmat,t);
  else if(ds.cell)cycleCell(ds.cell);
});
document.addEventListener("change",e=>{if(e.target.id==="rp-from"||e.target.id==="rp-to"){S.rep={p:"custom",from:$("#rp-from").value,to:$("#rp-to").value};render();return;}if(e.target.id==="dprPick"&&e.target.value){S.dprDate=e.target.value;loadDpr(S.dprDate);render();}});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape")closeOverlay();
  if(e.key==="Enter"&&e.target.matches("tr[data-edit]"))openSlab(e.target.dataset.edit);
});
async function loadDpr(date){if(getDpr(date)||!S.db)return;try{const s=await S.db.doc("dpr/"+date).get();if(s.exists){S.dprExtra[date]=s.data();render();renderDprBy();}}catch(e){}}
function route(){if(location.hash==="#simple"){SHOW_ALL=false;try{localStorage.removeItem("dsSiteFull");}catch(x){}history.replaceState(null,"","#today");}const h=location.hash.replace("#","");S.view=navViews().some(v=>v[0]===h)?h:homeView();render();if(S.view==="dpr")renderDprBy();}
window.addEventListener("hashchange",()=>{route();window.scrollTo(0,0);});
function setRole(){
  const r=$("#role");
  if(S.canWrite===false){r.className="role";r.innerHTML="<i></i><span>View only</span>";}
  else{r.className="role edit";r.innerHTML=`<i></i><span>${S.canEdit?"Full access":"Can update"}</span>`;}
}

/* ================= boot ================= */
(async()=>{
  const db=window.claude&&window.claude.use?await window.claude.use("db"):null;
  if(!db){$("#app").innerHTML=`<div class="notice">Loading…</div>`;$("#role").innerHTML="<i></i><span>Offline</span>";return;}
  S.db=db;
  const user=await window.claude.use("user");S.user=user;
  if(user){S.me=await user.id();S.canWrite=await user.can("data.write");S.canEdit=await user.canEdit();S.role=user.role?await user.role():null;}
  try{S.dl=await window.claude.use("downloads");}catch(e){S.dl=null;}
  setRole();
  const h=location.hash.replace("#","");S.view=navViews().some(v=>v[0]===h)?h:homeView();
  const fail=()=>{$("#app").innerHTML=`<div class="notice">Lost the connection to the project data. Reload the page to reconnect.</div>`;};
  db.collection("data/plan/towers").onSnapshot(s=>{S.towers=s.docs.map(d=>d.data()).sort((a,b)=>(a.order||0)-(b.order||0));S.loaded.t=true;render();},fail);
  db.collection("progress").onSnapshot(s=>{S.progress=Object.fromEntries(s.docs.map(d=>[d.id,d.data()]));S.loaded.p=true;render();},fail);
  db.collection("hindrances").onSnapshot(s=>{S.hind=s.docs.map(d=>({id:d.id,...d.data()}));render();},()=>{});
  db.collection("dpr").orderBy("date","desc").limit(1000).onSnapshot(s=>{S.dpr=Object.fromEntries(s.docs.map(d=>[d.id,d.data()]));render();if(S.view==="dpr")renderDprBy();},()=>{});
  db.collection("materials").orderBy("date","desc").limit(1000).onSnapshot(s=>{S.mats=Object.fromEntries(s.docs.map(d=>[d.id,d.data()]));render();},()=>{});
  db.collection("works").onSnapshot(s=>{S.works=Object.fromEntries(s.docs.map(d=>[d.id,d.data()]));render();},()=>{});
  db.collection("orders").onSnapshot(s=>{S.orders=Object.fromEntries(s.docs.map(d=>[d.id,d.data()]));render();},()=>{});
  db.collection("pours").onSnapshot(s=>{S.pours=Object.fromEntries(s.docs.map(d=>[d.id,{id:d.id,...d.data()}]));render();},()=>{});
  const net=()=>{$("#offline").hidden=navigator.onLine;};window.addEventListener("online",net);window.addEventListener("offline",net);net();
  let day=todayIso();setInterval(()=>{if(todayIso()!==day){day=todayIso();render();}},60000);
})();
