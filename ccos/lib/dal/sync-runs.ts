import {randomUUID} from "node:crypto";
import type {Db} from "../live-auth";
import type {SessionUser} from "../authz";
import {scorecardAccess} from "./scorecard-live";
export type RunSource="native_cron"|"native_catchup"|"native_manual"|"aggregate_import";
type RunStatus="complete"|"partial"|"already_captured"|"failed"|"conflict";
type Counts={processed?:number;inserted?:number;unchanged?:number;conflicts?:number;unmatched?:number;missingCash?:number;missingCounts?:number;missingBalance?:number};
export type RunReceipt={source:RunSource;report_date:string;started_at:string;finished_at:string|null;status:RunStatus|"running";expected:number;processed:number;inserted:number;unchanged:number;conflicts:number;unmatched:number;missing_cash:number;missing_counts:number;missing_balance:number};
export async function startRun(q:Db["query"],source:RunSource,date:string,expected:number){
 const id=randomUUID();
 await q("insert into public.scorecard_sync_runs(id,source,report_date,expected) values($1,$2,$3,$4)",[id,source,date,expected]);
 return id;
}
export async function finishRun(q:Db["query"],id:string,status:RunStatus,c:Counts={}){
 await q(`update public.scorecard_sync_runs set finished_at=now(),status=$2,processed=$3,inserted=$4,unchanged=$5,conflicts=$6,unmatched=$7,missing_cash=$8,missing_counts=$9,missing_balance=$10 where id=$1 and status='running'`,
 [id,status,c.processed??0,c.inserted??0,c.unchanged??0,c.conflicts??0,c.unmatched??0,c.missingCash??0,c.missingCounts??0,c.missingBalance??0]);
}
export async function runReceipts(u:SessionUser,db:Db){
 if(!scorecardAccess(u))return [];
 return recentReceipts(db);
}
// Restricted aggregate ingestion health API additionally verifies the existing import credential.
export async function recentReceipts(db:Db){
 return db.query<RunReceipt>(`select source,report_date::text,started_at::text,finished_at::text,status,expected,processed,inserted,unchanged,conflicts,unmatched,missing_cash,missing_counts,missing_balance from public.scorecard_sync_runs order by started_at desc limit 30`);
}
