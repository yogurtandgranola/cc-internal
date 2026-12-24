import {z} from "zod";
import {timingSafeEqual} from "node:crypto";
import {nyDate} from "./scorecard-live-metrics";
import {propertyId,packetAllowed,privateCatalog} from "./scorecard-registry";
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d=>{try{return new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;}catch{return false;}});
const timestamp=z.iso.datetime({offset:true});
const sourceRef=z.string().regex(/^(gmail|drive|notion|meow|rm|asana):[a-zA-Z0-9._/-]{3,200}$/);
const money=z.number().finite().min(0).max(9999999999);
const count=z.number().int().min(0).max(100000);
const prop=propertyId;
export const packetSchema=z.object({propertyId:prop,reportDate:date,month:date,receivedAt:timestamp,sourceRef:sourceRef.refine(s=>s.startsWith("gmail:")||s.startsWith("drive:")),occupied:count.nullable(),units:count.positive().nullable(),reportedDue:money.nullable(),reportedPaid:money.nullable(),owed:money.nullable(),moveIns:count.nullable(),moveOuts:count.nullable(),qualityNote:z.enum(["count_conflict","denominator_unverified","source_totals_only"])}).strict().superRefine((p,ctx)=>{
 if(p.month!==p.reportDate.slice(0,7)+"-01"||p.occupied!=null&&p.units!=null&&p.occupied>p.units)ctx.addIssue({code:"custom",message:"Invalid report month or count"});
 if(p.qualityNote!=="source_totals_only"&&(p.occupied!==null||p.units!==null))ctx.addIssue({code:"custom",message:"Disputed counts must be null"});
});
const metric=z.enum(["noi_actual","noi_budget","unrestricted_cash","obligations_30d","infill_paying","infill_target","paying_households","rent_due","rent_cash"]);
const kinds=z.enum(["closed_accounting","approved_plan","bank_reconciliation","obligations_register","verified_infill","verified_pm"]);
const allowed:Record<z.infer<typeof metric>,z.infer<typeof kinds>>={noi_actual:"closed_accounting",noi_budget:"approved_plan",unrestricted_cash:"bank_reconciliation",obligations_30d:"obligations_register",infill_paying:"verified_infill",infill_target:"approved_plan",paying_households:"verified_pm",rent_due:"verified_pm",rent_cash:"verified_pm"};
export const evidenceSchema=z.object({propertyId:prop,metric,period:date,asOf:date,receivedAt:timestamp,sourceKind:kinds,sourceRef,value:z.number().finite().min(-9999999999).max(9999999999)}).strict().superRefine((r,ctx)=>{
 if(r.sourceKind!==allowed[r.metric]||r.metric!=="noi_actual"&&r.metric!=="noi_budget"&&r.value<0)ctx.addIssue({code:"custom",message:"Invalid metric evidence"});
 if(["paying_households","infill_target","infill_paying"].includes(r.metric)&&!Number.isInteger(r.value))ctx.addIssue({code:"custom",message:"Counts must be integers"});
 if(r.metric.startsWith("noi_")&&!r.period.endsWith("-01"))ctx.addIssue({code:"custom",message:"NOI period must be first day of month"});
 if(!r.metric.startsWith("noi_")&&r.period!==r.asOf)ctx.addIssue({code:"custom",message:"Weekly/date observations require matching period"});
 if(r.metric==="noi_actual"&&r.asOf.slice(0,7)<=r.period.slice(0,7))ctx.addIssue({code:"custom",message:"NOI actual must be closed after month ends"});
 if(r.period>r.asOf&&r.metric!=="noi_budget")ctx.addIssue({code:"custom",message:"Period is after observation date"});
 if(r.metric==="noi_budget"&&r.sourceKind!=="approved_plan")ctx.addIssue({code:"custom",message:"Budget approval required"});
});
export const importSchema=z.object({packets:z.array(packetSchema).max(30).default([]),evidence:z.array(evidenceSchema).max(300).default([]),refreshRentManager:z.boolean().default(false),registerProperties:z.boolean().default(false)}).strict();
export type ScorecardImport=z.infer<typeof importSchema>;
export function authorizedImport(header:string|null,secret:string|undefined):boolean{
 if(!secret||secret.length<32||!header?.startsWith("Bearer "))return false;
 const a=Buffer.from(header.slice(7)),b=Buffer.from(secret);return a.length===b.length&&timingSafeEqual(a,b);
}
export function validImportDates(input:ScorecardImport,now=new Date()):boolean{
 const today=nyDate(now);
 const catalog=privateCatalog(undefined,today);
 return input.packets.every(r=>packetAllowed(r.propertyId,r.reportDate,catalog)&&r.reportDate<=today&&r.reportDate<=nyDate(new Date(r.receivedAt))&&new Date(r.receivedAt)<=now)&&
 input.evidence.every(r=>r.asOf<=today&&r.asOf<=nyDate(new Date(r.receivedAt))&&new Date(r.receivedAt)<=now);
}
