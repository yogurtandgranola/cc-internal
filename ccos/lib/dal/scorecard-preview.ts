import { can, type SessionUser } from "../authz";
import { currentPeriodCollections, rollingNoiToBudget, payingHouseholdChange, unrestrictedCashHeadroom, payingInfill, physicalOccupancy, type Kpi } from "../kpi";
import type { LinkedObservation, MetricKey } from "../scorecard-observations";
import { DEMO_PROPERTIES, WEEKS, SOURCES, demoObservations } from "./scorecard-demo";
export { SOURCES } from "./scorecard-demo";

export const METRICS = ["noi","paying","collections","cash","infill"] as const;
export type Metric = typeof METRICS[number];
export const LABELS:Record<Metric,string>={noi:"NOI vs budget",paying:"Net paying households",collections:"Current-period collections",cash:"30-day cash headroom",infill:"Paying infill placements"};
export const TARGETS:Record<Metric,string>={noi:"3 closed months · example target 100%",paying:"Property-specific target · confirm Jan 5",collections:"Month to date · 95% PM pass; <90% red; 97% stabilized / 90% turnaround scope to confirm",cash:"Unrestricted cash less 30-day obligations · reserve floor TBD",infill:"Income-producing placements vs example weekly plan"};
type Result={key:Metric;kpi:Kpi;numerator:number|null;denominator:number|null;evidence:LinkedObservation[];reason:string|null};
export type PropertyResult={id:string;name:string;stage:string;channel:string;metrics:Record<Metric,Result>;registered:Kpi;registeredUnits:number|null;registeredOccupied:number|null;infillCost:number|null};
export type Aggregate={key:Metric;kpi:Kpi;covered:number;total:number;period:string;numerator:number|null;denominator:number|null};
export const previewEnabled=(env:Record<string,string|undefined>=process.env)=>env.CCOS_SCORECARD_PREVIEW==="1" && env.NODE_ENV==="development" && !env.VERCEL && !env.VERCEL_ENV && env.CCOS_MODE==="demo" &&
 !Object.keys(env).some(k=>/^(POSTGRES_|DATABASE_URL$|SUPABASE_|NEXT_PUBLIC_SUPABASE_|RENTMANAGER_|ASANA_ACCESS_TOKEN$|MEOW_|OPENAI_API_KEY$|ANTHROPIC_API_KEY$|GOOGLE_GENERATIVE_AI_API_KEY$)/.test(k)&&!!env[k]);
export const previewAllowed=(u:SessionUser|null)=>!!u && !u.live && !u.mustChangePassword && u.active && u.grants.some(g=>(g.role==="owner_admin"&&g.scopeType==="org")||(g.role==="ops_manager"&&g.scopeType==="department"&&g.scopeId==="operations")) && DEMO_PROPERTIES.every(p=>can(u,"view_property_financials",{type:"property",department:"operations",id:p.id,propertyId:p.id}));
const days=(date:string,n:number)=>new Date(Date.parse(date+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
const lastThreeMonths=(date:string)=>{const d=new Date(date+"T00:00:00Z");return [3,2,1].map(n=>new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-n,1)).toISOString().slice(0,10));};
const endMonth=(s:string)=>{const d=new Date(s+"T00:00:00Z");return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).toISOString().slice(0,10)};
const sum=(a:number[])=>a.reduce((x,y)=>x+y,0);
function make(key:Metric,kpi:Kpi,a:number|null,b:number|null,evidence:LinkedObservation[]):Result{return {key,kpi,numerator:a,denominator:b,evidence,reason:kpi.reason??null};}
function derive(key:Metric,a:number|null,b:number|null):Kpi {
 switch(key){
 case "noi":return rollingNoiToBudget(a,b);
 case "paying":return payingHouseholdChange(a,b);
 case "collections":return currentPeriodCollections(a,b);
 case "cash":return unrestrictedCashHeadroom(a,b);
 case "infill":return payingInfill(a,b);
 }
}
export function scoreProperties(data:LinkedObservation[],cutoff:string,propertyIds:readonly string[]):PropertyResult[]{
 return DEMO_PROPERTIES.filter(p=>propertyIds.includes(p.id)).map(p=>{
 const all=data.filter(r=>r.propertyId===p.id && r.receivedAt<=cutoff && r.asOf<=cutoff);
 // Exact period, exact source-as-of; any ambiguity or old/missing source yields unavailable.
 const find=(key:MetricKey,period:string,asOf=period)=>{
  const rows=all.filter(r=>r.key===key&&r.period===period&&r.asOf===asOf);
  return rows.length===1?rows[0]!:null;
 };
 const pair=(key:Metric,a:LinkedObservation|null,b:LinkedObservation|null)=>make(key,derive(key,a?.value??null,b?.value??null),a?.value??null,b?.value??null,[a,b].filter((x):x is LinkedObservation=>x!==null));
 const months=lastThreeMonths(cutoff);
 const actual=months.map(m=>find("noi_actual",m,endMonth(m))),budget=months.map(m=>find("noi_budget",m,endMonth(m)));
 const a=actual.every(x=>x!==null)?sum(actual.map(x=>x!.value)):null,b=budget.every(x=>x!==null)?sum(budget.map(x=>x!.value)):null;
 const noi=make("noi",derive("noi",a,b),a,b,[...actual,...budget].filter((x):x is LinkedObservation=>x!==null));
 const unit=find("registered_units",cutoff),occ=find("registered_occupied",cutoff),cost=find("infill_cost",cutoff);
 const payingNow=find("paying_households",cutoff),payingPrior=find("paying_households",days(cutoff,-7));
 // A paying count above registered occupied is an inconsistency, never quietly clipped.
 const pNow=payingNow && occ && payingNow.value<=occ.value?payingNow:null;
 const prevOcc=find("registered_occupied",days(cutoff,-7));
 const pPrior=payingPrior && prevOcc && payingPrior.value<=prevOcc.value?payingPrior:null;
 const collections=pair("collections",find("current_paid",cutoff),find("charges_due",cutoff));
 return {...p,registered:physicalOccupancy(occ?.value,unit?.value),registeredUnits:unit?.value??null,registeredOccupied:occ?.value??null,infillCost:cost?.value??null,
 metrics:{noi,paying:pair("paying",pNow,pPrior),collections,cash:pair("cash",find("unrestricted_cash",cutoff),find("obligations_30d",cutoff)),infill:pair("infill",find("infill_paying",cutoff),find("infill_target",cutoff))}};
 });
}
export function aggregate(rows:PropertyResult[],key:Metric,period:string):Aggregate {
 const included=rows.map(r=>r.metrics[key]).filter(r=>r.kpi.value!==null && r.numerator!==null && r.denominator!==null);
 const a=included.length?sum(included.map(x=>x.numerator!)):null,b=included.length?sum(included.map(x=>x.denominator!)):null;
 const kpi=derive(key,a,b);
 return {key,kpi,covered:included.length,total:rows.length,period,numerator:a,denominator:b};
}
export function getScorecardPreview(user:SessionUser,week?:string,property?:string){
 if(!previewAllowed(user))return null;
 const cutoff=week===undefined?WEEKS.at(-1)!:WEEKS.includes(week)?week:null;
 const ids=property===undefined||property==="all"?DEMO_PROPERTIES.map(p=>p.id):DEMO_PROPERTIES.some(p=>p.id===property)?[property]:null;
 if(!cutoff||!ids)return null;
 const {observations,review}=demoObservations();
 const rows=scoreProperties(observations,cutoff,ids);const aggregateMetrics=METRICS.map(k=>aggregate(rows,k,cutoff));
 const index=WEEKS.indexOf(cutoff);const dates=WEEKS.slice(0,index+1);
 const trend=dates.map(w=>({week:w,metrics:METRICS.map(k=>aggregate(scoreProperties(observations,w,ids),k,w))}));
 const sources=Object.values(SOURCES);
 return {cutoff,rows,aggregateMetrics,dates,trend,sources,reviewCount:review.length,availableDates:WEEKS,properties:DEMO_PROPERTIES,selection:property??"all"};
}
