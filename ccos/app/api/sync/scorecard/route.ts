import {NextResponse} from "next/server";
import {defaultDb} from "@/lib/live-auth";
import {authorizedImport,importSchema,validImportDates} from "@/lib/scorecard-import";
import {appendSnapshot} from "@/lib/dal/scorecard-live-write";
import {runNativeSync} from "@/lib/connectors/rentmanager-live";
import {privateCatalog,registerCatalog,verifiedOperatingAt} from "@/lib/scorecard-registry";
import {startRun,finishRun,recentReceipts} from "@/lib/dal/sync-runs";
import {nyDate} from "@/lib/scorecard-live-metrics";
export const maxDuration=60;
export const dynamic="force-dynamic";
export async function POST(req:Request){
 if(process.env.VERCEL_ENV!=="production"||!authorizedImport(req.headers.get("authorization"),process.env.SCORECARD_IMPORT_TOKEN))
  return NextResponse.json({error:"Not allowed"},{status:401});
 try{
  if(!req.headers.get("content-type")?.startsWith("application/json"))return NextResponse.json({error:"JSON required"},{status:415});
  // Limit body before parsing. The internal client sends aggregate observations only.
  const reader=req.body?.getReader();if(!reader)return NextResponse.json({error:"Body required"},{status:400});
  let length=0;const chunks:Uint8Array[]=[];
  while(true){const x=await reader.read();if(x.done)break;length+=x.value.byteLength;if(length>131072){await reader.cancel();return NextResponse.json({error:"Body too large"},{status:413});}chunks.push(x.value);}
  const parsed=importSchema.safeParse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  if(!parsed.success||!validImportDates(parsed.data))return NextResponse.json({error:"Invalid source record or date"},{status:400});
  const {packets,evidence,refreshRentManager,registerProperties}=parsed.data,db=defaultDb();
  const catalog=privateCatalog();
  // Registration and ingestion are different requests to avoid partial catalog writes.
  if(registerProperties){
   if(packets.length||evidence.length||refreshRentManager)return NextResponse.json({error:"Register separately"},{status:400});
   return NextResponse.json(await db.tx(q=>registerCatalog(q,catalog)));
  }
  const existing=new Set((await db.query<{id:string}>("select id from public.properties where status='owned'")).map(p=>p.id));
  if([...packets,...evidence].some(p=>!existing.has(p.propertyId)||!verifiedOperatingAt(p.propertyId,nyDate(new Date()),catalog,true)))return NextResponse.json({error:"Unmapped property"},{status:400});
  // A newly controlled property's first full accounting month must start after verified control.
  if(evidence.some(e=>catalog.some(p=>p.id===e.propertyId&&(e.asOf<p.verifiedSince||e.metric==="noi_actual"&&e.period<p.verifiedSince))))return NextResponse.json({error:"Pre-control evidence"},{status:400});
  const result=await db.tx(async q=>{
    await q("select pg_advisory_xact_lock(hashtext('scorecard-aggregate-import'))");
    const receipt=packets.length||evidence.length?await startRun(q,"aggregate_import",nyDate(new Date()),packets.length+evidence.length):null;
    let inserted=0,unchanged=0,conflicts=0;
    for(const p of packets){
      const prior=await q<{evidence_ref:string|null;registered_occupied:number|null;registered_units:number|null;reported_charges:string|null;reported_paid:string|null;gross_delinquency:string|null;quality_note:string|null;received_at:string;registered_move_ins:number|null;registered_move_outs:number|null}>(`select evidence_ref,registered_occupied,registered_units,reported_charges::text,reported_paid::text,gross_delinquency::text,quality_note,received_at::text,registered_move_ins,registered_move_outs from public.scorecard_snapshots where property_id=$1 and source='rm_weekly_packet' and report_date=$2`,[p.propertyId,p.reportDate]);
      if(prior.length){const a=prior[0]!,num=(x:string|null)=>x===null?null:Number(x);if(a.evidence_ref===p.sourceRef&&Date.parse(a.received_at)===Date.parse(p.receivedAt)&&a.registered_occupied===p.occupied&&a.registered_units===p.units&&num(a.reported_charges)===p.reportedDue&&num(a.reported_paid)===p.reportedPaid&&num(a.gross_delinquency)===p.owed&&a.quality_note===p.qualityNote&&a.registered_move_ins===p.moveIns&&a.registered_move_outs===p.moveOuts)unchanged++;else conflicts++;continue;}
      const wrote=await appendSnapshot({query:q},{propertyId:p.propertyId,source:"rm_weekly_packet",date:p.reportDate,month:p.month,received:p.receivedAt,occupied:p.occupied,units:p.units,owed:p.owed,reportedDue:p.reportedDue,reportedPaid:p.reportedPaid,moveIns:p.moveIns,moveOuts:p.moveOuts,evidenceRef:p.sourceRef,qualityNote:p.qualityNote});
      if(wrote.length)inserted++;else unchanged++;
    }
    for(const e of evidence){
      const r=await q<{value:string;source_kind:string;received_at:string}>(`select value::text,source_kind,received_at::text from public.scorecard_evidence where property_id=$1 and metric=$2 and period=$3 and as_of=$4 and source_ref=$5`,[e.propertyId,e.metric,e.period,e.asOf,e.sourceRef]);
      if(r.length){if(Number(r[0]!.value)===e.value&&r[0]!.source_kind===e.sourceKind&&Date.parse(r[0]!.received_at)===Date.parse(e.receivedAt))unchanged++;else conflicts++;continue;}
      const wrote=await q(`insert into public.scorecard_evidence(property_id,metric,period,as_of,received_at,source_kind,source_ref,value)
      values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning property_id`,[e.propertyId,e.metric,e.period,e.asOf,e.receivedAt,e.sourceKind,e.sourceRef,e.value]);
      if(wrote.length)inserted++;else unchanged++;
    }
    await q("insert into public.audit_events(actor,action,target,ok) values('scorecard-import','scorecard.import',$1,$2)",[`${inserted} inserted; ${unchanged} unchanged; ${conflicts} conflicts`,conflicts===0]);
    if(receipt)await finishRun(q,receipt,conflicts?"conflict":"complete",{processed:inserted+unchanged+conflicts,inserted,unchanged,conflicts});
    return {inserted,unchanged,conflicts};
  });
  if(refreshRentManager){
    // Reuses the existing same-date idempotent catch-up. Never creates another queue.
    try{
     const refresh=await runNativeSync(db,"native_catchup");
     return NextResponse.json({...result,refreshStatus:refresh.refreshStatus,refreshed:refresh.saved,unmatchedCount:refresh.unmatchedCount,nativeInserted:refresh.inserted,nativeUnchanged:refresh.unchanged,missingCash:refresh.missingCash,missingCounts:refresh.missingCounts,missingBalance:refresh.missingBalance},{status:result.conflicts?409:refresh.refreshStatus==="partial"?502:200});
    }catch{return NextResponse.json({...result,refreshStatus:"failed"},{status:502});}
  }
  return NextResponse.json(result,{status:result.conflicts?409:200});
 }catch{return NextResponse.json({error:"Import failed validation or persistence"},{status:400});}
}

// Restricted health/readback: dates and coverage only, no underlying money/resident data.
export async function GET(req:Request){
 if(process.env.VERCEL_ENV!=="production"||!authorizedImport(req.headers.get("authorization"),process.env.SCORECARD_IMPORT_TOKEN))return NextResponse.json({error:"Not allowed"},{status:401});
 try{
  const db=defaultDb();
  const catalog=privateCatalog(),today=nyDate(new Date());
  const properties=(await db.query<{id:string}>("select id from public.properties where status='owned' order by id")).filter(p=>verifiedOperatingAt(p.id,today,catalog,true));
  const ids=properties.map(p=>p.id),since=ids.map(id=>catalog.find(p=>p.id===id)?.verifiedSince??null);
  const [snapshots,evidence,runs]=await Promise.all([
   db.query(`select s.property_id,s.source,count(*)::int as records,min(s.report_date)::text as first,max(s.report_date)::text as last from public.scorecard_snapshots s join unnest($1::text[],$2::date[]) as v(id,since) on v.id=s.property_id and (v.since is null or s.report_date>=v.since) group by s.property_id,s.source order by s.property_id,s.source`,[ids,since]),
   db.query(`select e.property_id,e.metric,count(distinct e.period)::int as periods,min(e.period)::text as first,max(e.period)::text as last from public.scorecard_evidence e join unnest($1::text[],$2::date[]) as v(id,since) on v.id=e.property_id and (v.since is null or e.as_of>=v.since and (e.metric<>'noi_actual' or e.period>=v.since)) group by e.property_id,e.metric order by e.property_id,e.metric`,[ids,since]),
   recentReceipts(db)
  ]);
  return NextResponse.json({properties:properties.map(p=>p.id),onboarding:privateCatalog().filter(p=>p.stage==="onboarding").map(p=>p.id),snapshots,evidence,runs},{headers:{"Cache-Control":"no-store"}});
 }catch{return NextResponse.json({error:"Coverage unavailable"},{status:503});}
}
