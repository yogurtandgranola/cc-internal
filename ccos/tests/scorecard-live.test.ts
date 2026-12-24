import {describe,it,expect} from "vitest";
import {rentCashByProperty,nyDate,type RentCharge,type PaymentEvidence} from "@/lib/scorecard-live-metrics";
import {scorecardAccess,getLiveScorecard} from "@/lib/dal/scorecard-live";
import {propertyForRmId,matchProperty} from "@/lib/connectors/rentmanager-live";
import type {SessionUser} from "@/lib/authz";
const today="2026-12-22";
const charge:RentCharge={ChargeID:1,AccountID:2,PropertyID:9,UnitID:10,ChargeTypeID:53,Amount:400,TransactionDate:"2026-12-01",Allocations:[{AllocationID:11,PaymentID:20,ChargeID:1,PropertyID:9,UnitID:10,Amount:400,TransactionDate:"2026-12-03",IsCash:true,AllocationType:"PrepayAllocation"}]};
const payment:PaymentEvidence={PaymentID:20,TransactionDate:"2026-11-30",ReversalDate:null};
const tenants=[{TenantID:2,PropertyID:9,Status:"Current"}];
const owner:SessionUser={id:"owner",email:"owner@example.test",name:"Owner",active:true,live:true,sessionVersion:1,grants:[{role:"owner_admin",scopeType:"org",scopeId:null}]};
describe("live scorecard source contracts",()=>{
 it("verifies cash prepaid before the month when applied to current rent and distinct billed units",()=>{expect(rentCashByProperty(9,[charge],[payment],tenants,today)).toEqual({due:400,cash:400,paidUnits:1,reason:null});});
 it("excludes noncash, future, reversed and nonrent",()=>{
  const noncash={...charge,Allocations:[{...charge.Allocations![0]!,IsCash:false}]};
  expect(rentCashByProperty(9,[noncash],[],tenants,today).cash).toBe(0);
  const credit={...charge,Allocations:[{...charge.Allocations![0]!,AllocationType:"CreditAllocation",PaymentID:-1,IsCash:true}]};
  expect(rentCashByProperty(9,[credit],[],tenants,today)).toEqual({due:400,cash:0,paidUnits:0,reason:null});
  const unknown={...charge,Allocations:[{...charge.Allocations![0]!,AllocationType:"Unknown"}]};
  expect(rentCashByProperty(9,[unknown],[payment],tenants,today).cash).toBeNull();
  expect(rentCashByProperty(9,[charge],[{...payment,ReversalDate:"2026-12-05"}],tenants,today).cash).toBe(0);
  expect(rentCashByProperty(9,[{...charge,ChargeTypeID:55}],[payment],tenants,today).cash).toBeNull();
  expect(rentCashByProperty(9,[{...charge,TransactionDate:"2026-12-23"}],[payment],tenants,today).cash).toBeNull();
 });
 it("fails closed for missing allocation, payment, duplicate charge, or overapplication",()=>{
  for(const rows of [[{...charge,Allocations:undefined}],[charge,charge],[{...charge,Allocations:[{...charge.Allocations![0]!,Amount:500}]}]])expect(rentCashByProperty(9,rows,[payment],tenants,today).cash).toBeNull();
  expect(rentCashByProperty(9,[charge],[],tenants,today).cash).toBeNull();
 });
 it("prioritizes matching property IDs, not partial names; uses New York date",()=>{expect(propertyForRmId(13)).toBe("deerfield-mhc");expect(propertyForRmId(5)).toBeNull();expect(matchProperty("Deerfield Other")).toBeNull();expect(nyDate(new Date("2026-12-24T02:00:00Z"))).toBe("2026-12-23");});
 it("uses exact role scopes and refuses live data for demo/pm",()=>{
  expect(scorecardAccess(owner)).toBe(true);expect(scorecardAccess({...owner,live:false})).toBe(false);
  expect(scorecardAccess({...owner,grants:[{role:"ops_manager",scopeType:"department",scopeId:"operations"}]})).toBe(true);
  expect(scorecardAccess({...owner,grants:[{role:"external_pm",scopeType:"property",scopeId:"a"}]})).toBe(false);
 });
 it("excludes old reports from exact-date aggregate, never fabricates weeks, weights cash correctly",async()=>{
  const properties=[{id:"a",name:"A",department:"operations",entity_id:null},{id:"b",name:"B",department:"operations",entity_id:null},{id:"c",name:"C",department:"operations",entity_id:null}];
  const snap=(id:string,date:string,due:string,cash:string)=>({property_id:id,source:"rm_live",report_date:date,month:"2026-12-01",received_at:date+"T11:00:00Z",registered_occupied:5,registered_units:10,rent_due:due,rent_cash:cash,cash_paid_units:3,gross_delinquency:"10",reported_paid:null,reported_charges:null});
  const data=[snap("a",today,"100","50"),snap("b",today,"300","300"),snap("c","2026-12-15","100","100")];
  const db={query:async(sql:string)=>sql.includes("from public.properties")?properties:sql.includes("from public.scorecard_evidence")?[]:data} as never;
  const m=await getLiveScorecard(owner,db,today,undefined,new Date("2026-12-23T12:00:00Z"));
  expect(m?.summary.collections.covered).toBe(2);expect(m?.summary.collections.value).toBe(87.5);expect(m?.summary.total).toBe(3);expect(m?.history).toHaveLength(2);expect(m?.summary.noi.value).toBeNull();
  expect(await getLiveScorecard(owner,db,today,"x")).toBeNull();
 });
});
import {authorizedImport,importSchema,validImportDates} from "@/lib/scorecard-import";
it("rejects missing credentials, unsafe input, unknown properties and disputed occupancy",()=>{
 const secret="x".repeat(64);
 expect(authorizedImport("Bearer "+secret,secret)).toBe(true);
 expect(authorizedImport("Bearer "+"y".repeat(64),secret)).toBe(false);
 expect(authorizedImport(null,secret)).toBe(false);
 const p={propertyId:"emporia",reportDate:"2026-12-21",month:"2026-12-01",receivedAt:"2026-12-21T10:00:00Z",sourceRef:"gmail:example123",occupied:94,units:195,reportedDue:100,reportedPaid:90,owed:15,moveIns:0,moveOuts:0,qualityNote:"count_conflict"};
 expect(importSchema.safeParse({packets:[p]}).success).toBe(false);
 const a=importSchema.parse({packets:[{...p,occupied:null,units:null}]});
 expect(validImportDates(a,new Date("2026-12-23T12:00:00Z"))).toBe(true);
 expect(validImportDates(a,new Date("2026-12-20T12:00:00Z"))).toBe(false);
 expect(validImportDates(importSchema.parse({packets:[{...p,propertyId:"unknown",occupied:null,units:null}]}),new Date("2026-12-23T12:00:00Z"))).toBe(false);
 expect(importSchema.safeParse({evidence:[{propertyId:"emporia",metric:"noi_actual",period:"2026-12-01",asOf:"2026-12-21",receivedAt:"2026-12-22T12:00:00Z",sourceKind:"closed_accounting",sourceRef:"gmail:example",value:100}]}).success).toBe(false);
});

import {privateCatalog,packetAllowed,registerCatalog,controlledAt} from "@/lib/scorecard-registry";
it("allows only configured operating properties, not onboarding or pre-control packets",()=>{
 const sample=(id:string,stage:"operating"|"onboarding")=>({id,name:id,city:"Test City",state:"PA",stage,provider:"third_party",verifiedSince:"2026-12-04",sourceRef:"gmail:fixture123",manual:"https://app.notion.com/p/"+"a".repeat(32)});
 const catalog=privateCatalog(JSON.stringify([sample("test-park","operating"),sample("pending-park","onboarding")]),"2026-12-24");
 expect(packetAllowed("test-park","2026-12-04",catalog)).toBe(true);
 expect(packetAllowed("test-park","2026-12-03",catalog)).toBe(false);
 expect(packetAllowed("pending-park","2026-12-24",catalog)).toBe(false);
 expect(controlledAt("test-park","2026-12-03",catalog)).toBe(false);
 expect(controlledAt("test-park","2026-12-04",catalog)).toBe(true);
 expect(packetAllowed("test-park","2026-12-24",[{...catalog[0]!,provider:"native"}])).toBe(false);
 expect(packetAllowed("unknown","2026-12-24",catalog)).toBe(false);
 expect(()=>privateCatalog(JSON.stringify([sample("test-park","operating"),sample("test-park","operating")]),"2026-12-24")).toThrow();
});
it("registers only operating properties, idempotently, and refuses changed identities",async()=>{
 const sample=(id:string,stage:"operating"|"onboarding")=>({id,name:id,city:"Test City",state:"PA",stage,provider:"third_party",verifiedSince:"2026-12-04",sourceRef:"gmail:fixture123",manual:"https://app.notion.com/p/"+"a".repeat(32)});
 const catalog=privateCatalog(JSON.stringify([sample("test-park","operating"),sample("pending-park","onboarding")]),"2026-12-24");
 const rows:Record<string,unknown>[]=[];
 const q=async(sql:string,params:unknown[]=[])=>{
  if(sql.includes("from public.organizations"))return [{id:"org"}];
  if(sql.startsWith("select id,org_id"))return rows.filter(x=>x.id===params[0]||x.name===params[1]);
  if(sql.startsWith("insert into public.properties"))rows.push({id:params[0],org_id:params[1],name:params[2],city:params[3],state:params[4],status:"owned"});
  return [];
 };
 expect(await registerCatalog(q as never,catalog)).toEqual({registered:1,registryUnchanged:0});
 expect(await registerCatalog(q as never,catalog)).toEqual({registered:0,registryUnchanged:1});
 expect(rows).toHaveLength(1);
 await expect(registerCatalog(q as never,[{...catalog[0]!,name:"Changed label"}])).rejects.toThrow("Catalog identity conflict");
});
