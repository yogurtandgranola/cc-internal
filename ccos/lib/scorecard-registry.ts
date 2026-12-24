// Private production catalog, supplied by an authenticated deployment administrator.
// The data import credential can apply this allowlist, but cannot supply property identities.
import {z} from "zod";
import type {Db} from "./live-auth";
import {SEED_PROPERTIES} from "./seed-properties";
import {nyDate} from "./scorecard-live-metrics";
export const propertyId=z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d=>{try{return new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;}catch{return false;}});
const catalogSchema=z.array(z.object({
 id:propertyId,name:z.string().trim().min(2).max(120),city:z.string().trim().min(2).max(100),state:z.string().regex(/^[A-Z]{2}$/),
 stage:z.enum(["operating","onboarding"]),provider:z.enum(["third_party","native"]),verifiedSince:date,
 sourceRef:z.string().regex(/^gmail:[a-zA-Z0-9]{5,80}$/),manual:z.string().regex(/^https:\/\/app\.notion\.com\/p\/[a-f0-9]{32}$/)
}).strict()).max(100).refine(list=>new Set(list.map(x=>x.id)).size===list.length&&new Set(list.map(x=>x.name.toLowerCase())).size===list.length);
export type CatalogEntry=z.infer<typeof catalogSchema>[number];
export function privateCatalog(raw=process.env.SCORECARD_PROPERTY_CATALOG,today=nyDate(new Date())):CatalogEntry[]{
 if(!raw)return [];
 const catalog=catalogSchema.parse(JSON.parse(raw));
 if(catalog.some(p=>p.verifiedSince>today))throw new Error("Future catalog verification");
 return catalog;
}
export function controlledAt(id:string,date:string,catalog:CatalogEntry[]):boolean{
 const p=catalog.find(x=>x.id===id);
 return !p||p.stage==="operating"&&date>=p.verifiedSince;
}
// An admin-created row is not by itself proof of acquisition/control.
export function verifiedOperatingAt(id:string,date:string,catalog:CatalogEntry[],strict=catalog.length>0||process.env.VERCEL_ENV==="production"){
 return (catalog.some(p=>p.id===id)||SEED_PROPERTIES.some(p=>p.id===id)||!strict)&&controlledAt(id,date,catalog);
}
export function packetAllowed(id:string,reportDate:string,catalog:CatalogEntry[]):boolean{
 if(["emporia","parktown","spring-brook"].includes(id))return true;
 return catalog.some(p=>p.id===id&&p.stage==="operating"&&p.provider==="third_party"&&reportDate>=p.verifiedSince);
}
export async function registerCatalog(q:Db["query"],catalog:CatalogEntry[]){
 if(!catalog.length)throw new Error("No private catalog configured");
 const orgs=await q<{id:string}>("select id from public.organizations");
 if(orgs.length!==1)throw new Error("Ambiguous organization");
 const org=orgs[0]!.id;
 await q("select pg_advisory_xact_lock(hashtext('scorecard-property-catalog'))");
 let registered=0,registryUnchanged=0;
 for(const p of catalog.filter(x=>x.stage==="operating")){
  const existing=await q<{id:string;org_id:string;name:string;city:string|null;state:string|null;status:string}>("select id,org_id,name,city,state,status from public.properties where id=$1 or lower(name)=lower($2)",[p.id,p.name]);
  if(existing.length){
   const x=existing[0]!;
   if(existing.length!==1||x.id!==p.id||x.org_id!==org||x.name!==p.name||x.city!==p.city||x.state!==p.state||x.status!=="owned")throw new Error("Catalog identity conflict");
   registryUnchanged++;continue;
  }
  if(p.provider==="native")throw new Error("Native property requires existing verified source mapping");
  await q("insert into public.properties(id,org_id,name,city,state,links) values($1,$2,$3,$4,$5,$6::jsonb)",[p.id,org,p.name,p.city,p.state,JSON.stringify({notion:p.manual})]);
  registered++;
 }
 await q("insert into public.audit_events(actor,action,target,ok) values('scorecard-import','scorecard.registry',$1,true)",[`${registered} registered; ${registryUnchanged} unchanged`]);
 return {registered,registryUnchanged};
}
