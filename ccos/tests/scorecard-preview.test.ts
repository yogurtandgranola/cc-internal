import { describe, expect, it } from "vitest";
import { aggregate, getScorecardPreview, previewAllowed, previewEnabled, scoreProperties } from "@/lib/dal/scorecard-preview";
import { demoObservations, DEMO_PROPERTIES, WEEKS } from "@/lib/dal/scorecard-demo";
import { ingestObservations, type Observation } from "@/lib/scorecard-observations";
import type { SessionUser } from "@/lib/authz";
import { rollingNoiToBudget, payingHouseholdChange, unrestrictedCashHeadroom, payingInfill } from "@/lib/kpi";
const owner:SessionUser={id:"u",email:"example@demo.example",name:"Demo Owner",active:true,sessionVersion:1,grants:[{role:"owner_admin",scopeType:"org",scopeId:null}]};
const latest=WEEKS.at(-1)!;
describe("scorecard staging safety",()=>{
 it("fails closed without an explicit dev flag, in Vercel, production, live mode or when a real credential exists",()=>{
 const dev={CCOS_SCORECARD_PREVIEW:"1",NODE_ENV:"development",CCOS_MODE:"demo"};
 expect(previewEnabled(dev)).toBe(true);expect(previewEnabled({})).toBe(false);
 for(const env of [{VERCEL:"1"},{VERCEL_ENV:"preview"},{NODE_ENV:"production"},{CCOS_MODE:"live"},{POSTGRES_URL:"forbidden"},{RENTMANAGER_PASSWORD:"forbidden"},{ASANA_ACCESS_TOKEN:"forbidden"}])expect(previewEnabled({...dev,...env})).toBe(false);
 });
 it("rejects restricted, live, inactive, and temporary password users",()=>{
 expect(previewAllowed(owner)).toBe(true);
 expect(previewAllowed({...owner,grants:[{role:"ops_manager",scopeType:"department",scopeId:"operations"}]})).toBe(true);
 expect(previewAllowed({...owner,grants:[{role:"ops_manager",scopeType:"property",scopeId:"demo-harbor"}]})).toBe(false);
 expect(previewAllowed({...owner,grants:[{role:"ops_manager",scopeType:"department",scopeId:"ir"}]})).toBe(false);
 for(const u of [{...owner,live:true},{...owner,active:false},{...owner,mustChangePassword:true},{...owner,grants:[{role:"external_pm" as const,scopeType:"property" as const,scopeId:"demo-harbor"}]}])expect(getScorecardPreview(u)).toBeNull();
 expect(getScorecardPreview(owner,"2027-01-05")).toBeNull();
 expect(getScorecardPreview(owner,undefined,"unknown")).toBeNull();
 });
});
describe("history and metric-level evidence",()=>{
 it("retains thirteen historical snapshots, never substitutes a stale source or registered occupancy",()=>{
 const m=getScorecardPreview(owner)!;expect(m.trend).toHaveLength(13);expect(m.cutoff).toBe(latest);
 const grove=m.rows.find(p=>p.id==="demo-grove")!;
 expect(grove.registered.value).not.toBeNull();expect(grove.metrics.paying.kpi.value).toBeNull();
 expect(grove.metrics.cash.kpi.value).toBeNull();expect(grove.metrics.noi.kpi.value).toBeNull();
 expect(m.aggregateMetrics.find(x=>x.key==="paying")?.covered).toBe(3);
 expect(m.aggregateMetrics.find(x=>x.key==="collections")?.covered).toBe(3);
 expect(m.aggregateMetrics.find(x=>x.key==="cash")?.covered).toBe(3);
 expect(m.aggregateMetrics.find(x=>x.key==="noi")?.covered).toBe(3);
 expect(m.aggregateMetrics.find(x=>x.key==="infill")?.covered).toBe(4);
 const prev=getScorecardPreview(owner,WEEKS.at(-2))!;
 expect(prev.rows.find(p=>p.id==="demo-grove")?.metrics.cash.kpi.value).not.toBeNull();
 expect(prev.trend).toHaveLength(12);
 });
 it("filters property before aggregating, retains traceable source/period/received dates",()=>{
 const m=getScorecardPreview(owner,latest,"demo-harbor")!;
 expect(m.rows.map(r=>r.id)).toEqual(["demo-harbor"]);expect(m.aggregateMetrics.every(x=>x.total===1)).toBe(true);
 for(const r of Object.values(m.rows[0]!.metrics))for(const e of r.evidence){expect(e.propertyId).toBe("demo-harbor");expect(e.receivedAt<=latest).toBe(true);expect(e.asOf<=latest).toBe(true);}
 });
 it("aggregates collections by dollars, not the mean of property percentages",()=>{
 const m=getScorecardPreview(owner)!;const a=m.aggregateMetrics.find(x=>x.key==="collections")!;
 expect(a.kpi.value).toBeCloseTo(a.numerator!/a.denominator!*100);
 expect(a.covered).toBe(3);
 });
 it("requires three complete closed months and rejects ambiguous observations",()=>{
 const rows=demoObservations().observations;
 const p=rows.find(r=>r.propertyId==="demo-harbor"&&r.key==="current_paid"&&r.period===latest)!;
 const duplicate={...p,externalRecordId:"duplicate record"};
 const filtered=scoreProperties([...rows,duplicate],latest,["demo-harbor"]);
 expect(filtered[0]!.metrics.collections.kpi.value).toBeNull();
 expect(aggregate(filtered,"collections",latest).kpi.value).toBeNull();
 });
 it("does not use a report received after the historical cutoff",()=>{
 const rows=demoObservations().observations.map(r=>r.propertyId==="demo-birch"&&r.key==="current_paid"&&r.period===latest?{...r,receivedAt:"2026-12-24"}:r);
 expect(scoreProperties(rows,latest,["demo-birch"])[0]!.metrics.collections.kpi.value).toBeNull();
 });
 it("quarantines inconsistent paying counts above registered occupied",()=>{
 const rows=demoObservations().observations.map(r=>r.propertyId==="demo-birch"&&r.key==="paying_households"&&r.period===latest?{...r,value:500}:r);
 expect(scoreProperties(rows,latest,["demo-birch"])[0]!.metrics.paying.kpi.value).toBeNull();
 });
});
describe("append-only ingestion",()=>{
 const x:Observation={source:"rm",externalPropertyId:"source-id-1",externalRecordId:"weekly-1",key:"paying_households",period:"2026-12-15",asOf:"2026-12-15",receivedAt:"2026-12-15",value:20,unit:"count"};
 const links=[{source:"rm" as const,externalPropertyId:"source-id-1",propertyId:"demo-harbor",confirmed:true}];
 it("dedupes identical replays; later weeks create new records; conflicting values are reviewed",()=>{
 const first=ingestObservations([], [x],links);
 const next=ingestObservations(first.observations,[x,{...x,value:22},{...x,externalRecordId:"weekly-2",period:"2026-12-22",asOf:"2026-12-22",receivedAt:"2026-12-22",value:21}],links);
 expect(next.unchanged).toBe(1);expect(next.review).toHaveLength(1);expect(next.observations.map(r=>r.value)).toEqual([20,21]);
 });
 it("rejects missing/ambiguous source mappings, invalid units, reserved negative counts and invalid date",()=>{
 expect(ingestObservations([], [x],[]).review).toHaveLength(1);
 expect(ingestObservations([], [x],[...links,...links]).review).toHaveLength(1);
 expect(ingestObservations([], [{...x,value:-1},{...x,unit:"$"},{...x,period:"2026-02-30"},{...x,source:"bank"}],links).review).toHaveLength(4);
 });
 it("all fixture records use explicit stable IDs",()=>{
 const d=demoObservations();expect(d.review).toHaveLength(0);expect(new Set(d.observations.map(x=>x.propertyId)).size).toBe(DEMO_PROPERTIES.length);
 });
});
describe("financial math",()=>{
 it("preserves zero and negative headroom where real, missing remains unavailable",()=>{
 expect(rollingNoiToBudget(950,1000).value).toBe(95);expect(rollingNoiToBudget(950,0).value).toBeNull();
 expect(payingHouseholdChange(20,20).value).toBe(0);expect(payingHouseholdChange(null,20).value).toBeNull();
 expect(unrestrictedCashHeadroom(100,200).value).toBe(-100);expect(unrestrictedCashHeadroom(null,200).value).toBeNull();
 expect(payingInfill(0,0).value).toBe(0);expect(payingInfill(0,null).value).toBeNull();
 });
});
