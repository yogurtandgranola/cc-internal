import {describe,it,expect} from "vitest";
import type {SessionUser} from "@/lib/authz";
import {reportAvailability,evidenceLink} from "@/lib/scorecard-availability";
import {getScopedLiveScorecard,getLiveScorecard} from "@/lib/dal/scorecard-live";
import {verifiedOperatingAt} from "@/lib/scorecard-registry";
import * as demo from "@/lib/dal";
import {nativeCoverage,runNativeSync,nativePropertyIds} from "@/lib/connectors/rentmanager-live";
const owner:SessionUser={id:"owner",name:"Owner",email:"owner@test.example",active:true,live:true,sessionVersion:1,grants:[{role:"owner_admin",scopeType:"org",scopeId:null}]};
const today="2026-12-24",now=new Date(today+"T15:00:00Z");
const props=[{id:"deerfield-mhc",name:"A",department:"operations",entity_id:null},{id:"emporia",name:"B",department:"operations",entity_id:null}];
const snap=(id:string,date:string,source:string)=>({property_id:id,source,report_date:date,month:date.slice(0,7)+"-01",received_at:date+"T14:00:00Z",registered_occupied:5,registered_units:10,rent_due:source==="rm_live"?"100":null,rent_cash:source==="rm_live"?"80":null,cash_paid_units:source==="rm_live"?3:null,gross_delinquency:"10",reported_paid:"90",reported_charges:"100",quality_note:source==="rm_live"?null:"source_totals_only"});
describe("production readiness",()=>{
 it("uses source-specific freshness and allows weekly grace without an invented first packet",()=>{
  expect(reportAvailability(today,"2026-12-21","weekly")).toBe("on_cadence");
  expect(reportAvailability(today,"2026-12-21","daily")).toBe("late");
  expect(reportAvailability(today,"2026-12-23","daily")).toBe("on_cadence");
  expect(reportAvailability(today,null,"weekly")).toBe("awaiting_first");
  expect(reportAvailability(today,"2026-12-16","weekly")).toBe("on_cadence");
  expect(reportAvailability(today,"2026-12-15","weekly")).toBe("late");
 });
 it("does not silently treat an admin-created or onboarding property as operating",()=>{
  expect(verifiedOperatingAt("unmapped-park",today,[],true)).toBe(false);
  expect(verifiedOperatingAt("deerfield-mhc",today,[],true)).toBe(true);
 });
 it("never turns arbitrary source text into an external link",()=>{
  expect(evidenceLink("gmail:1a1234567890abcd")).toContain("mail.google.com");
  expect(evidenceLink("drive:../../example.com")).toBeNull();
  expect(evidenceLink("notion:javascript:alert")).toBeNull();
  expect(evidenceLink("rm:abc")).toBeNull();
 });
 it("denies prototype data in real sessions, and scopes actual property data and accounting",async()=>{
  expect(demo.listProperties(owner)).toEqual([]);expect(demo.getProperty(owner,"emporia")).toBeNull();
  expect(demo.listDeals(owner)).toEqual([]);expect(demo.listInvestors(owner)).toEqual([]);expect(demo.listTasks(owner)).toEqual([]);
  const data=[snap("deerfield-mhc",today,"rm_live"),snap("emporia","2026-12-21","rm_weekly_packet")];
  let evidenceQueried=false;const q=async(sql:string,params?:unknown[])=>{if(sql.includes("from public.properties"))return props;if(sql.includes("from public.scorecard_evidence")){evidenceQueried=true;return [];}return data.filter(d=>(params?.[0] as string[]).includes(d.property_id));};
  const db={query:q} as never;
  const scoped:SessionUser={...owner,grants:[{role:"external_pm",scopeType:"property",scopeId:"deerfield-mhc"}]};
  const model=await getScopedLiveScorecard(scoped,db,today,undefined,now);
  expect(model?.rows.map(r=>r.id)).toEqual(["deerfield-mhc"]);expect(model?.management).toBe(false);expect(evidenceQueried).toBe(false);
  expect(await getScopedLiveScorecard(scoped,db,today,"emporia",now)).toBeNull();expect(await getLiveScorecard(scoped,db,today,undefined,now)).toBeNull();
  expect(await getScopedLiveScorecard({...scoped,mustChangePassword:true},db,today,undefined,now)).toBeNull();
  const m=await getLiveScorecard(owner,db,today,"emporia",now);expect(m?.rows[0]?.availability).toBe("on_cadence");expect(m?.summary.collections.value).toBeNull();expect(m?.rows[0]?.collections.value).toBeNull();
  expect(await getLiveScorecard(owner,db,"2026-02-30",undefined,now)).toBeNull();
 });
 it("cannot pair native billed rent with third-party cash or merge incompatible paid-unit counts",async()=>{
  const data=[{...snap("deerfield-mhc",today,"rm_live"),rent_cash:null},snap("emporia",today,"rm_weekly_packet")];
  const e={property_id:"deerfield-mhc",metric:"rent_cash",period:today,as_of:today,received_at:today+"T14:00:00Z",source_kind:"verified_pm",source_ref:"gmail:test",value:"99"};
  const db={query:async(sql:string)=>sql.includes("from public.properties")?props:sql.includes("from public.scorecard_evidence")?[e]:data} as never;
  const m=await getLiveScorecard(owner,db,today,undefined,now);
  expect(m?.summary.collections.value).toBeNull();expect(m?.summary.registered.covered).toBe(1);
 });
 it("records already-captured on same-date replay without reaching source or writing snapshots",async()=>{
  const ids=nativePropertyIds();const writes:string[]=[];
  const q=async(sql:string)=>{writes.push(sql);return sql.includes("from public.scorecard_snapshots")?ids.map(id=>({property_id:id,rent_due:"100",rent_cash:"80",cash_paid_units:3,registered_occupied:5,registered_units:10,gross_delinquency:"10"})):[];};
  const f=async()=>{throw Error("should not fetch")};
  const r=await runNativeSync({query:q} as never,"native_cron",f as never,{},now);
  expect(r.refreshStatus).toBe("already_captured");expect(r.inserted).toBe(0);expect(r.unchanged).toBe(ids.length);expect(writes.filter(sql=>sql.includes("scorecard_sync_runs"))).toHaveLength(2);
  expect((await nativeCoverage(q as never,today)).processed).toBe(ids.length);
 });
 it("records native failure without returning source errors",async()=>{
  const writes:unknown[][]=[];const q=async(_sql:string,p:unknown[]=[])=>{writes.push(p);return [];};
  await expect(runNativeSync({query:q} as never,"native_cron",fetch,{},now)).rejects.toThrow("Native refresh failed");
  expect(writes.at(-1)?.[1]).toBe("failed");
 });
});
