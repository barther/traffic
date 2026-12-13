#!/usr/bin/env node
// Sweetwater Road signal study: headless batch runner for the simulation core inside the demo page.
// No rendering, no wall-clock dependence: the core advances in fixed 0.05 s steps from seeded random streams.
//
//   node sweetwater-study.js <demo.html> validate            existing-condition runs to set beside the GDOT capacity table
//   node sweetwater-study.js <demo.html> plans               timing plans for the unified signal, all documented profiles
//   node sweetwater-study.js <demo.html> capacity            demand multipliers 50% to 150% of each profile
//   node sweetwater-study.js <demo.html> rail                railroad and failure scenarios
//   node sweetwater-study.js <demo.html> grid                the timing grid search (see below); PROFILES=2031AM,2031PM to continue it
//   node sweetwater-study.js <demo.html> webster             Webster's cycle and splits from the documented volumes
//   node sweetwater-study.js <demo.html> run '{"stage":4,"profile":"2053PM","plan":"split","seeds":5}'
//
// Every command prints JSON lines; add --out file.json to save the collected rows. SEEDS=n sets the number of replications.
//
// A plan is {max:[US 78, Sweetwater, northbound-left arrow, Temple, US 78 lefts], split, noSBL}: maximum greens in seconds. With split:true the
// second and third numbers are southbound and northbound. noSBL:true prohibits southbound lefts at Temple and at US 78 and runs the northbound left
// on its arrow only. noTW:true prohibits only the left into Temple, noSL:true only the left onto US 78; nlProt:true puts the northbound left on
// its arrow only without prohibiting anything.
//
// WHAT WAS RUN FOR THE DECEMBER 2026 STUDY, AND WHAT WAS NOT
//   grid      84 plans for each of 2023AM, 2023PM, 2053AM, 2053PM (336 runs of 30 min after a 5 min warm-up, 2 seeds):
//               P (lefts prohibited)  US 78 {45,60,75,90} x Sweetwater {24,28,34} x US 78 lefts {12,16,22}, arrow 8, Temple 8      36 plans
//               S (split)             US 78 {60,75,90} x southbound {24,28} x northbound {24,28,32} x lefts {16,22}, Temple 8      36 plans
//               C (as proposed)       US 78 {45,60,75} x Sweetwater {20,28} x lefts {10,16}, arrow 8, Temple 8                     12 plans
//             Run twice: once before the eastbound no-turn-on-red rule (results/grid_no_ntor.jsonl) and once with it (results/grid.jsonl).
//             Not re-run after the Temple Street no-turn-on-red rule was added.
//   final     the best plan of each kind for each hour, 5 seeds, 1 h after a 5 min warm-up, plus the existing signal (stages 1 and 3),
//             with both no-turn-on-red rules (results/final.jsonl)
//   capacity  demand at 50, 75, 100, 125, 150 % of the four hours, 3 seeds, 45 min (results/capacity.jsonl)
//   rail      nine train and failure scenarios on 2023 PM traffic, 3 seeds (results/rail.json)
//   NOT RUN   2031, 2033 and 2051 were not searched; they reuse the 2023 and 2053 plans. Minimum greens, gap times, yellow and all-red intervals,
//             Temple and arrow maxima and the minimum US 78 green were held fixed. Sweetwater maxima below 24 s were not tried, and 24 s won
//             everywhere. No adaptive plan, no off-peak or night plan, no pedestrians, no rerouting of the prohibited southbound lefts.
//             To continue: PROFILES=2031AM,2031PM,2033AM,2033PM,2051AM,2051PM node sweetwater-study.js <demo.html> grid --out more.json
//             and edit gridPlans() below to widen the ranges. A plan with ntor:false runs without the two no-turn-on-red rules.
//
// SECOND REVIEW (same day). Fixed in the page: Temple right-turners were given a US 78 movement and some were deleted by the left-turn
// prohibition; the geometry file compared the 33 ft sign with the wrong line. Added here: trip time from edge to edge (trip, tripAll), the same
// start and end at every stage; plan options noTW, noSL, twHold, nlProt; run options wlBay, elBay (bay length, m) and trackShift (m).
// final, capacity and rail were re-run on the corrected page. The grid was not; its lefts-prohibited rows differ by about one vehicle an hour.
//   results/left.jsonl   each southbound left prohibited separately, 5 seeds, 1 h
//   results/tw.jsonl     US 78 left prohibited, Temple left waiting behind the stop line (twHold), four hours, 5 seeds
//   results/x.jsonl      tag bay: westbound left bay 150, 200, 300 ft for 2023, 2033, 2053 PM; tag shift: track 7 ft closer to US 78;
//                        tag short: shorter maximum greens against the 90 s first-in-line limit
//   NOT RUN   demand-actuated protected southbound left; rerouting of prohibited movements; a southbound left-turn lane.
//
// The existing signal's maximum greens in these runs are Webster's: [58,32,6,8,10] for 2023 to 2033 and [76,41,6,9,12] for 2051 and 2053.
// Results are deterministic for a given page, plan, profile and seed.
'use strict';
const fs=require('fs');
function load(file){ const s=fs.readFileSync(file,'utf8'),a=s.indexOf('/*CORE-START*/'),b=s.indexOf('/*CORE-END*/'); if(a<0||b<0) throw new Error('simulation core markers not found in '+file);
  return new Function(s.slice(a,b)+';return {createSim:createSim,runMatrix:runMatrix,TESTS:TESTS};')(); }

// Timing plans. Maximum greens in seconds: [US 78 through, southbound, northbound left (or northbound phase when split), Temple, US 78 lefts].
const PLANS={
  placeholder:{max:[30,24,14,14,12],split:false,note:'original placeholder timing, Sweetwater directions together'},
  split:{max:[30,24,24,14,12],split:true,note:'placeholder timing, Sweetwater directions served one at a time'},
  nolefts:{max:[30,24,14,14,12],split:false,noSBL:true,note:'placeholder timing, southbound left turns prohibited at Temple and at US 78'}
};
const SEEDS=[20261212,71,815,2137,4099,90210,31337,5150,777,123457];
const LOS_SIG=d=>d<=10?'A':d<=20?'B':d<=35?'C':d<=55?'D':d<=80?'E':'F';
const LOS_STOP=d=>d<=10?'A':d<=15?'B':d<=25?'C':d<=35?'D':d<=50?'E':'F';
const APPS=['EB','WB','NB','SB','Temple'];

function runOne(mod,o){
  const sim=mod.createSim(),S=sim.S,K=sim.K,dt=K.dt;
  const plan=typeof o.plan==='string'?PLANS[o.plan]:(o.plan||PLANS.placeholder);
  S.seed=o.seed; S.load=o.load||1; S.profile=o.profile; S.recallMin=5; sim.setStage(o.stage);
  if(plan.max){ K.mainMax=plan.max[0]; K.entryMax=plan.max[1]; K.swMax=Math.max(K.swMax,plan.max[1]); if(plan.split) K.nbMax=plan.max[2]; else K.nlMax=plan.max[2]; K.templeMax=plan.max[3]; K.leftMax=plan.max[4]; }
  K.split=!!plan.split; K.noSBL=!!plan.noSBL; K.noTW=!!plan.noTW; K.noSL=!!plan.noSL; K.twHold=!!plan.twHold; K.nlProt=!!(plan.noSBL||plan.nlProt);
  // Sensitivity options. wlBay / elBay: length in metres of the westbound / eastbound left-turn bay on US 78 (the page has 31.5 and 30).
  // trackShift: metres to move the track toward US 78 (2.1 puts the south rail 33 ft from the US 78 edge; the page has 40.6 ft).
  if(sim.SWITCH){ sim.SWITCH.WL.at=94-(o.wlBay||31.5); sim.SWITCH.EL.at=54-(o.elBay||30); }
  if(o.trackShift){ const d=o.trackShift; K.trkN+=d; K.trkS+=d; K.rrLine+=d; K.nbTrkA-=d; K.nbTrkB-=d; K.nbRR-=d; } if(plan.ntor===false||o.ntor===false) K.ntor=false; if(plan.mainMin) K.mainMin=plan.mainMin;
  S.flags.traffic=o.profile==='heavy'?2:3;
  const warm=o.warm==null?300:o.warm,dur=o.dur||3600,total=warm+dur,ev=o.events||[];
  let base=null,qMax={},qSum={},qN=0,growth=[],recov=[],preWas=false,preEnd=null,qAtPre=0; let stalls=0,holdSec=0; const stalled=[];
  const unserved=()=>{ const q={}; for(const v of S.veh) if(!v.out){ q[v.app]=(q[v.app]||0)+1; } for(const e of S.pend){ const a=({EB0:'EB',ER:'EB',WB0:'WB',NB:'NB',NL:'NB',SB:'SB',TP:'Temple'})[e.path]; q[a]=(q[a]||0)+1; } return q; };
  const tot=q=>Object.values(q).reduce((a,b)=>a+b,0);
  const steps=Math.round(total/dt);
  for(let i=0;i<steps;i++){
    const t=S.t;
    for(const e of ev) if(!e.done&&t>=warm+e.at){ e.done=true; if(e.type==='train') sim.addTrain(e.dir); else if(e.type==='block') S.flags.blocked=e.on; else if(e.type==='fault') S.flags.fault=e.on;
      else if(e.type==='stall'){ const c=S.veh.filter(v=>v.path==='SB'&&v.origin==='SB'&&v.x<50&&!v.turn).sort((a,b)=>b.x-a.x)[0]; if(c){ c.stall={x:78,until:1e9}; stalled.push({v:c,for:e.for||60,at:null}); } else e.done=false; } }   // no southbound through vehicle upstream yet: try again next step
    if(o.trainEvery&&t>=warm&&Math.floor((t-warm)/o.trainEvery)!==Math.floor((t-dt-warm)/o.trainEvery)) sim.addTrain();
    sim.step(); if(S.halt) break;
    if(S.zoneHold) holdSec+=dt;
    for(const q of stalled){ if(q.at===null&&q.v.x>=77.7&&q.v.v<0.1){ q.at=S.t; stalls++; } if(q.at!==null&&!q.end&&S.t>=q.at+q.for){ q.v.stall.until=S.t; q.end=true; } }   // the 60 s start when the vehicle has actually stopped in the zone
    if(base===null&&S.t>=warm){ base=Object.assign({},S.counters); S.perf.delay={}; S.perf.trip={}; S.perf.wait={}; S.perf.head={}; }
    if(base&&i%100===0){ const q=unserved(); qN++; for(const a of APPS){ const n=q[a]||0; qSum[a]=(qSum[a]||0)+n; if(!(qMax[a]>=n)) qMax[a]=n; }
      const m=(S.t-warm)/900; if(m>=growth.length+1) growth.push(tot(q));
      // recovery after a train: time from the gates rising until the unserved count is back to what it was when the train was called
      if(S.pre&&!preWas){ qAtPre=tot(q); } if(!S.pre&&preWas){ preEnd=S.t; } if(preEnd!=null&&tot(q)<=qAtPre+2){ recov.push(S.t-preEnd); preEnd=null; } preWas=!!S.pre; }
  }
  if(preEnd!=null) recov.push(-1);   // never recovered within the run
  const C=S.counters,b=base||{},P=S.perf,r={stage:o.stage,profile:o.profile,load:o.load||1,plan:o.planName||(typeof o.plan==='string'?o.plan:'custom'),seed:o.seed,halt:!!S.halt,conflict:!!S.conflict};
  r.delay={}; r.served={}; let ds=0,dn=0;
  for(const a of APPS){ const d=P.delay[a]; r.delay[a]=d&&d.n?+(d.s/d.n).toFixed(1):null; r.served[a]=d?d.n:0; if(d&&a!=='Temple'){ ds+=d.s; dn+=d.n; } }
  r.delayInt=dn?+(ds/dn).toFixed(1):null;                    // all vehicles through the US 78 signal
  let as=0,an=0; for(const a of APPS){ const d=P.delay[a]; if(d){ as+=d.s; an+=d.n; } } r.delayAll=an?+(as/an).toFixed(1):null; r.servedAll=an;
  r.trip={}; { let ts=0,tn=0; for(const a of APPS){ const d=(P.trip||{})[a]; r.trip[a]=d&&d.n?+(d.s/d.n).toFixed(1):null; if(d){ ts+=d.s; tn+=d.n; } } r.tripAll=tn?+(ts/tn).toFixed(1):null; r.tripN=tn; }
  const q=unserved(); r.left=tot(q); r.leftBy=q; r.qMax=qMax; r.qMean={}; for(const a of APPS) r.qMean[a]=+((qSum[a]||0)/Math.max(1,qN)).toFixed(1);
  r.growth=growth; r.lead=+sim.headMax().s.toFixed(0); r.leadGrp=sim.headMax().g; r.longest=+sim.waitMax().toFixed(0);
  const w=[]; for(const g in P.wait) for(const x of P.wait[g]) w.push(x); for(const v of S.veh) if(!v.out) w.push(v.w); for(const e of S.pend) w.push(S.t-e.t); w.sort((x,y)=>x-y);
  r.p95=w.length?+w[Math.min(w.length-1,Math.ceil(w.length*0.95)-1)].toFixed(0):0;
  r.zoneStops=C.stood-(b.stood||0); r.zoneSec=+(C.zoneSec-(b.zoneSec||0)).toFixed(1); r.boxStops=C.boxStood-(b.boxStood||0); r.trackStops=C.blockages-(b.blockages||0);
  r.protBad=+(C.protBad-(b.protBad||0)).toFixed(1); r.unverified=C.unverified-(b.unverified||0); r.falseClear=C.falseClear-(b.falseClear||0); r.hard=C.hard-(b.hard||0); r.empty=C.empty-(b.empty||0);
  r.recovery=recov; r.cycles=P.ph.SW.n; r.stalls=stalls; r.holdSec=+holdSec.toFixed(1); return r;
}
// The candidate grid used for the timing search.
function gridPlans(){ const G=[];
  for(const m of [45,60,75,90]) for(const s of [24,28,34]) for(const l of [12,16,22]){ const max=[m,s,8,8,l]; G.push({name:'P'+max.join('/'),plan:{max,split:false,noSBL:true}}); }
  for(const m of [60,75,90]) for(const s of [24,28]) for(const n of [24,28,32]) for(const l of [16,22]){ const max=[m,s,n,8,l]; G.push({name:'S'+max.join('/'),plan:{max,split:true,noSBL:false}}); }
  for(const m of [45,60,75]) for(const s of [20,28]) for(const l of [10,16]){ const max=[m,s,8,8,l]; G.push({name:'C'+max.join('/'),plan:{max,split:false,noSBL:false}}); }
  return G; }
function stat(xs){ xs=xs.filter(x=>x!=null); const n=xs.length; if(!n) return {mean:null,ci:null,n:0}; const m=xs.reduce((a,b)=>a+b,0)/n; if(n<2) return {mean:+m.toFixed(1),ci:null,n};
  const sd=Math.sqrt(xs.reduce((a,b)=>a+(b-m)*(b-m),0)/(n-1)),tq=[0,12.71,4.30,3.18,2.78,2.57,2.45,2.36,2.31,2.26][Math.min(n-1,9)]; return {mean:+m.toFixed(1),ci:+(tq*sd/Math.sqrt(n)).toFixed(1),n}; }
// One configuration over several seeds: the same seed gives every alternative the same arrivals.
function runSet(mod,o){ const n=o.seeds||5,rs=[]; for(let i=0;i<n;i++) rs.push(runOne(mod,Object.assign({},o,{seed:SEEDS[i]})));
  const out={tag:o.tag||null,wlBay:o.wlBay||null,trackShift:o.trackShift||null,stage:o.stage,profile:o.profile,load:o.load||1,plan:o.planName||o.plan||'placeholder',reps:n,dur:o.dur||3600,variant:o.stage===4&&o.planName&&'CSP'.includes(o.planName[0])?o.planName[0]:null,delay:{},served:{},qMax:{}};
  for(const a of APPS){ out.delay[a]=stat(rs.map(r=>r.delay[a])); out.served[a]=stat(rs.map(r=>r.served[a])).mean; out.qMax[a]=Math.max(...rs.map(r=>r.qMax[a]||0)); }
  out.trip={}; for(const a of APPS) out.trip[a]=stat(rs.map(r=>r.trip[a])); out.tripAll=stat(rs.map(r=>r.tripAll));
  out.delayInt=stat(rs.map(r=>r.delayInt)); out.delayAll=stat(rs.map(r=>r.delayAll)); out.servedAll=stat(rs.map(r=>r.servedAll)); out.left=stat(rs.map(r=>r.left)); out.p95=stat(rs.map(r=>r.p95));
  out.lead=Math.max(...rs.map(r=>r.lead)); out.longest=Math.max(...rs.map(r=>r.longest)); out.leadGrp=rs.slice().sort((x,y)=>y.lead-x.lead)[0].leadGrp;
  for(const k of ['zoneStops','zoneSec','boxStops','trackStops','protBad','unverified','falseClear','hard']) out[k]=+rs.reduce((a,r)=>a+r[k],0).toFixed(1);
  out.halts=rs.filter(r=>r.halt).length; out.conflicts=rs.filter(r=>r.conflict).length;
  out.growth=rs[0].growth.map((_,j)=>+(rs.reduce((a,r)=>a+(r.growth[j]||0),0)/n).toFixed(0)); out.recovery=rs.map(r=>r.recovery); return out; }

// Webster's method for the unified signal from the documented volumes: critical flow ratios, optimum cycle and green splits.
function webster(vol,o){ o=o||{}; const s=o.sat||1650,sl=o.satLeft||1550;       // saturation flows, veh/h per lane (model discharges about 2.15 s per vehicle)
  const [EL,ET,ER,WL,WT,WR,NL,NT,NR,SL,ST,SR,Nin,NLT,NRT,TL,TR]=vol;
  const ph={main:Math.max(ET,WT+0)/s,sb:(SL+ST+SR)/s,nb:Math.max((NT+NR)/s,NL/sl),temple:Math.max(TL/s,TR/s),lefts:Math.max(EL,WL)/sl*(o.protectedShare==null?0.5:o.protectedShare)};
  if(!o.split) { ph.sw=Math.max(ph.sb,(NT+NR)/s); ph.nl=NL/sl*0.6; delete ph.sb; delete ph.nb; }
  const Y=Object.values(ph).reduce((a,b)=>a+b,0),n=Object.keys(ph).length,L=n*(o.lost||7.5);      // yellow 3.5 + all-red 1.5 + start-up and zone clearance
  const C0=Y<0.95?(1.5*L+5)/(1-Y):null,C=C0?Math.min(Math.max(C0,60),180):180,g={}; for(const k in ph) g[k]=+((C-L)*ph[k]/Y).toFixed(1);
  return {Y:+Y.toFixed(3),lost:L,C0:C0?+C0.toFixed(0):null,C:+C.toFixed(0),ratios:ph,greens:g}; }

module.exports={load,runOne,runSet,webster,gridPlans,PLANS,SEEDS,LOS_SIG,LOS_STOP,APPS,stat};
if(require.main===module){
  const args=process.argv.slice(2),oi=args.indexOf('--out'),outFile=oi>=0?args[oi+1]:null,file=args[0],cmd=args[1]||'validate',mod=load(file),rows=[];
  const emit=r=>{ rows.push(r); console.log(JSON.stringify(r)); };
  const profs=['2023AM','2023PM','2031AM','2031PM','2033AM','2033PM','2051AM','2051PM','2053AM','2053PM'];
  const seeds=+(process.env.SEEDS||5);
  if(cmd==='validate'){ for(const profile of ['2023AM','2023PM','2053AM','2053PM']) for(const stage of [1,3]) emit(runSet(mod,{stage,profile,plan:'placeholder',seeds})); }
  else if(cmd==='plans'){ const P=JSON.parse(process.env.PLANLIST||'null')||PLANS; for(const profile of (process.env.PROFILES?process.env.PROFILES.split(','):profs)) for(const name in P) emit(runSet(mod,{stage:4,profile,plan:P[name],planName:name,seeds})); }
  else if(cmd==='capacity'){ const P=JSON.parse(process.env.PLANLIST||'null')||PLANS; for(const profile of (process.env.PROFILES?process.env.PROFILES.split(','):['2023PM','2053AM','2053PM'])) for(const stage of (process.env.STAGES||'1,4').split(',').map(Number)) for(const name in (stage===4?P:{placeholder:PLANS.placeholder})) for(const load of [0.5,0.75,1,1.25,1.5]) emit(runSet(mod,{stage,profile,load,plan:stage===4?P[name]:'placeholder',planName:name,seeds:Math.min(seeds,3)})); }
  else if(cmd==='rail'){ const plan=process.env.PLAN_JSON?JSON.parse(process.env.PLAN_JSON):(process.env.PLAN||'split'),exist=process.env.EXIST_JSON?JSON.parse(process.env.EXIST_JSON):'placeholder',profile=process.env.PROFILE||'2023PM';
    const sc={'eastbound train':[{type:'train',dir:1,at:600}],'westbound train':[{type:'train',dir:-1,at:600}],'two trains, 5 min apart':[{type:'train',dir:1,at:600},{type:'train',dir:-1,at:900}],
      'train every 20 min':[{type:'train',dir:1,at:300},{type:'train',dir:-1,at:1500},{type:'train',dir:1,at:2700}],
      'exit blocked during a train':[{type:'train',dir:-1,at:600},{type:'block',on:true,at:640},{type:'block',on:false,at:760}],
      'detector failure, whole hour':[{type:'fault',on:true,at:0}],'detector failure with a train':[{type:'fault',on:true,at:0},{type:'train',dir:-1,at:600}],
      'vehicle stalled in the zone 60 s':[{type:'stall',at:600,for:60}],'exit blocked 45 s of every 150 s':Array.from({length:24},(_,i)=>[{type:'block',on:true,at:60+i*150},{type:'block',on:false,at:105+i*150}]).flat()};
    const only=process.env.SCENARIO; for(const stage of [1,4]) for(const name in sc){ if(only&&name.indexOf(only)<0) continue; const rs=[]; for(let i=0;i<Math.min(seeds,3);i++) rs.push(runOne(mod,{stage,profile,plan:stage===4?plan:exist,seed:SEEDS[i],events:sc[name].map(e=>Object.assign({},e))}));
      emit({scenario:name,stage,profile,plan:stage===4?(plan.name||plan):'existing',reps:rs.length,zoneStops:rs.reduce((a,r)=>a+r.zoneStops,0),zoneSec:+rs.reduce((a,r)=>a+r.zoneSec,0).toFixed(1),trackStops:rs.reduce((a,r)=>a+r.trackStops,0),boxStops:rs.reduce((a,r)=>a+r.boxStops,0),
        halts:rs.filter(r=>r.halt).length,conflicts:rs.filter(r=>r.conflict).length,protBad:+rs.reduce((a,r)=>a+r.protBad,0).toFixed(1),hard:rs.reduce((a,r)=>a+r.hard,0),stalls:rs.reduce((a,r)=>a+r.stalls,0),holdSec:+rs.reduce((a,r)=>a+r.holdSec,0).toFixed(1),falseClear:rs.reduce((a,r)=>a+r.falseClear,0),unverified:rs.reduce((a,r)=>a+r.unverified,0),delayAll:stat(rs.map(r=>r.delayAll)),left:stat(rs.map(r=>r.left)),lead:Math.max(...rs.map(r=>r.lead)),
        recovery:rs.map(r=>r.recovery)}); } }
  else if(cmd==='grid'){ for(const profile of (process.env.PROFILES?process.env.PROFILES.split(','):['2023AM','2023PM','2053AM','2053PM'])) for(const g of gridPlans()) emit(runSet(mod,{stage:4,profile,plan:g.plan,planName:g.name,seeds:+(process.env.SEEDS||2),dur:1800})); }
  else if(cmd==='run'){ const o=JSON.parse(args[2]); emit(o.seed!=null?runOne(mod,o):runSet(mod,o)); }
  else if(cmd==='webster'){ const src=fs.readFileSync(file,'utf8'),m=src.match(/var PROFILES=(\{.*?\});/); const PR=JSON.parse(m[1]); for(const k in PR) for(const split of [false,true]) emit(Object.assign({profile:k,split},webster(PR[k],{split}))); }
  if(outFile) fs.writeFileSync(outFile,JSON.stringify(rows,null,1));
}
