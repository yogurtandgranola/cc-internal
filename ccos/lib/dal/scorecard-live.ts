import { can,type SessionUser } from "../authz";
import type {Db} from "../live-auth";
import {currentPeriodCollections,physicalOccupancy,payingHouseholdChange,rollingNoiToBudget,unrestrictedCashHeadroom,payingInfill} from "../kpi";
import {privateCatalog,controlledAt} from "../scorecard-registry";
import {nyDate} from "../scorecard-live-metrics";
export const scorecardAccess=(u:SessionUser)=>u.live===true&&!u.mustChangePassword&&u.active&&u.grants.some(g=>(g.role==="owner_admin"&&g.scopeType==="org")||(g.role==="ops_manager"&&g.scopeType==="department"&&g.scopeId==="operations"));
type Property={id:string;name:string;department:"operations";entity_id:string|null};
type Snap={property_id:string;source:string;report_date:string;month:string;received_at:string;registered_occupied:number|null;registered_units:number|null;gross_delinquency:string|null;rent_due:string|null;rent_cash:string|null;cash_paid_units:number|null;reported_charges:string|null;reported_paid:string|null;evidence_ref?:string|null;quality_note?:string|null};
type Evidence={property_id:string;metric:string;period:string;as_of:string;received_at:string;source_kind:string;source_ref:string;value:string};
const n=(v:string|number|null)=>v==null?null:Number(v);
const sum=(a:number[])=>a.reduce((x,y)=>x+y,0);
const day=(d:string,delta:number)=>new Date(Date.parse(d+"T00:00:00Z")+delta*86400000).toISOString().slice(0,10);
function sourceRank(s:string){return s==="rm_live"?3:s==="rm_weekly_packet"||s==="rm_snapshot_upload"?2:1;}
export function latestAt(data:Snap[],id:string,cutoff:string,exact=false){
 return data.filter(x=>x.property_id===id&&x.report_date<=cutoff&&(!exact||x.report_date===cutoff)&&nyDate(new Date(x.received_at))<=cutoff)
 .sort((a,b)=>b.report_date.localeCompare(a.report_date)||sourceRank(b.source)-sourceRank(a.source))[0]??null;
}
export function evidenceAt(data:Evidence[],id:string,metric:string,period:string,cutoff:string){
 const rows=data.filter(e=>e.property_id===id&&e.metric===metric&&e.period===period&&e.as_of<=cutoff&&nyDate(new Date(e.received_at))<=cutoff)
 .sort((a,b)=>b.as_of.localeCompare(a.as_of));
 if(!rows.length)return null;
 const latest=rows.filter(r=>r.as_of===rows[0]!.as_of);
 if(new Set(latest.map(r=>Number(r.value))).size!==1)return null;
 return latest[0]!;
}
function atDate(data:Snap[],p:Property,date:string,evidence:Evidence[]=[]){
 const exact=latestAt(data,p.id,date,true), latest=latestAt(data,p.id,date);
 const old=latestAt(data,p.id,day(date,-7),true);
 const ev=(metric:string,period=date,cutoff=date)=>evidenceAt(evidence,p.id,metric,period,cutoff);
 const rd=ev("rent_due"),rc=ev("rent_cash"),paired=rd&&rc&&rd.source_ref===rc.source_ref;
 const rentDue=n(exact?.rent_due??(paired?rd.value:null)),rentCash=n(exact?.rent_cash??(paired?rc.value:null));
 const pe=ev("paying_households"),prevEv=ev("paying_households",day(date,-7),day(date,-7));
 const paid=exact?.cash_paid_units??n(pe?.value??null);
 const prior=date.slice(0,7)===day(date,-7).slice(0,7)?(exact?.source==="rm_live"&&old?.source==="rm_live"?old.cash_paid_units:pe&&prevEv?n(prevEv.value):null):null;
 const months=[3,2,1].map(i=>{const d=new Date(date+"T00:00:00Z");return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-i,1)).toISOString().slice(0,10)});
 const a=months.map(x=>ev("noi_actual",x)),b=months.map(x=>ev("noi_budget",x));
 const actual=a.every(Boolean)?sum(a.map(x=>n(x!.value)!)):null,budget=b.every(Boolean)?sum(b.map(x=>n(x!.value)!)):null;
 const ce=ev("unrestricted_cash"),oe=ev("obligations_30d"),ie=ev("infill_paying"),te=ev("infill_target");
 const cash=n(ce?.value??null),obligations=n(oe?.value??null),infill=n(ie?.value??null),target=n(te?.value??null);
 return {id:p.id,name:p.name,latest,exact,registered:physicalOccupancy(latest?.registered_occupied,latest?.registered_units),rentDue,rentCash,collections:rentCash!=null&&rentDue!=null&&rentCash>rentDue?currentPeriodCollections(null,null):currentPeriodCollections(rentCash,rentDue),paid,prior,change:payingHouseholdChange(paid,prior),
  actual,budget,noi:rollingNoiToBudget(actual,budget),cash,obligations,headroom:unrestrictedCashHeadroom(cash,obligations),infill,target,placements:payingInfill(infill,target),evidence:[...a,...b,rd,rc,pe,prevEv,ce,oe,ie,te].filter((e):e is Evidence=>!!e)};

}
function summarize(rows:ReturnType<typeof atDate>[]){
 const occ=rows.filter(r=>r.exact?.registered_units!=null&&r.exact?.registered_occupied!=null);
 const rent=rows.filter(r=>r.collections.value!=null);
 const paid=rows.filter(r=>r.paid!=null);
 const change=rows.filter(r=>r.change.value!=null);
 const owed=rows.filter(r=>r.exact?.source==="rm_live"&&r.exact?.gross_delinquency!=null);
 const noi=rows.filter(r=>r.noi.value!==null),cash=rows.filter(r=>r.headroom.value!==null),infill=rows.filter(r=>r.placements.value!==null);
 const total=rows.length;
 const rentable=sum(occ.map(r=>r.exact!.registered_units!)),occupied=sum(occ.map(r=>r.exact!.registered_occupied!));
 return {total,registered:{value:occ.length?physicalOccupancy(occupied,rentable).value:null,covered:occ.length,occupied,rentable},
  collections:{value:rent.length?currentPeriodCollections(sum(rent.map(r=>r.rentCash!)),sum(rent.map(r=>r.rentDue!))).value:null,covered:rent.length},
  paid:{value:paid.length?sum(paid.map(r=>r.paid!)):null,covered:paid.length},
  change:{value:change.length?sum(change.map(r=>r.change.value!)):null,covered:change.length},
  owed:{value:owed.length?sum(owed.map(r=>n(r.exact!.gross_delinquency)!)):null,covered:owed.length},
  noi:{value:noi.length?rollingNoiToBudget(sum(noi.map(r=>r.actual!)),sum(noi.map(r=>r.budget!))).value:null,covered:noi.length}, cash:{value:cash.length?sum(cash.map(r=>r.headroom.value!)):null,covered:cash.length},infill:{value:infill.length?sum(infill.map(r=>r.infill!)):null,target:infill.length?sum(infill.map(r=>r.target!)):null,covered:infill.length}};
}
export async function getLiveScorecard(u:SessionUser,db:Db,date?:string,property?:string,now=new Date()){
 if(!scorecardAccess(u))return null;
 const all=(await db.query<Property>("select id,name,department,entity_id from public.properties where status='owned' order by name"))
 .filter(p=>can(u,"view_property_financials",{type:"property",id:p.id,propertyId:p.id,department:p.department,entityId:p.entity_id??undefined}));
 if(property&&property!=="all"&&!all.some(p=>p.id===property))return null;
 const selected=property&&property!=="all"?all.filter(p=>p.id===property):all;
 const today=nyDate(now);
 const catalog=privateCatalog(undefined,today);
 const dataRaw=selected.length?await db.query<Snap>(`select property_id,source,report_date::text,month::text,received_at::text,registered_occupied,registered_units,gross_delinquency::text,rent_due::text,rent_cash::text,cash_paid_units,reported_charges::text,reported_paid::text,evidence_ref,quality_note from public.scorecard_snapshots where property_id=any($1::text[]) and report_date<=$2::date order by report_date desc`,[selected.map(p=>p.id),today]):[];
 const evidenceRaw=selected.length?await db.query<Evidence>(`select property_id,metric,period::text,as_of::text,received_at::text,source_kind,source_ref,value::text from public.scorecard_evidence where property_id=any($1::text[]) and as_of<=$2::date`,[selected.map(p=>p.id),today]):[];
 const data=dataRaw.filter(x=>controlledAt(x.property_id,x.report_date,catalog));
 const evidence=evidenceRaw.filter(x=>controlledAt(x.property_id,x.as_of,catalog)&&(!x.metric.startsWith("noi_actual")||controlledAt(x.property_id,x.period,catalog)));
 const dates=[...new Set([...data.map(x=>x.report_date),...evidence.map(x=>x.as_of).filter(Boolean)])].filter(d=>d<=today).sort().reverse();
 const cutoff=date??today;if(date&&date!==today&&!dates.includes(date))return null;
 // Weekly series chooses the last actually captured observation date in each rolling seven-day bucket.
 // No invented dates or carry-forward into aggregate cohorts; compare collection snapshots at equivalent dates.
 const included=(d:string)=>selected.filter(p=>controlledAt(p.id,d,catalog));
 const history=[];for(let i=0;i<26;i++){const end=day(cutoff,-7*i),start=day(end,-6);const observed=dates.find(d=>d<=end&&d>=start);if(observed)history.push({date:observed,...summarize(included(observed).map(p=>atDate(data,p,observed,evidence)))});}
 const rows=included(cutoff).map(p=>atDate(data,p,cutoff,evidence));
 const monthHistory=Array.from({length:12},(_,i)=>{
 const d=new Date(cutoff+"T00:00:00Z"),period=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-i-1,1)).toISOString().slice(0,10);
 const actual=included(cutoff).flatMap(p=>{const e=evidenceAt(evidence,p.id,"noi_actual",period,cutoff);return e?[{name:p.name,value:Number(e.value),ref:e.source_ref}]:[];});
 const matched=included(cutoff).flatMap(p=>{const a=evidenceAt(evidence,p.id,"noi_actual",period,cutoff),b=evidenceAt(evidence,p.id,"noi_budget",period,cutoff);return a&&b?[{actual:Number(a.value),budget:Number(b.value)}]:[];});
 return {period,actual:actual.length?sum(actual.map(a=>a.value)):null,covered:actual.length,actualSources:actual,matched:matched.length,budget:matched.length?sum(matched.map(a=>a.budget)):null,matchedActual:matched.length?sum(matched.map(a=>a.actual)):null};
 });
 const recorded=property&&property!=="all"?data.filter(x=>x.report_date<=cutoff&&nyDate(new Date(x.received_at))<=cutoff).sort((a,b)=>b.report_date.localeCompare(a.report_date)||sourceRank(b.source)-sourceRank(a.source)).slice(0,180):[];
 const onboarding=property&&property!=="all"?[]:catalog.filter(p=>p.stage==="onboarding").map(p=>({id:p.id,name:p.name,verifiedSince:p.verifiedSince,manual:p.manual}));
 return {all,rows,cutoff,today,monthHistory,recorded,onboarding,dates:[...new Set([today,...dates])],history,summary:summarize(rows),registeredCount:all.length};
}
