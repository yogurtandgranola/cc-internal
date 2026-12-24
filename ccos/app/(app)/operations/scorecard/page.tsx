import {notFound} from "next/navigation";
import {requireUser} from "@/lib/session";
import {defaultDb} from "@/lib/live-auth";
import {getLiveScorecard,scorecardAccess} from "@/lib/dal/scorecard-live";
import {runReceipts} from "@/lib/dal/sync-runs";
import {LiveScorecard} from "@/components/live-scorecard";
export const dynamic="force-dynamic";
export default async function Scorecard({searchParams}:{searchParams:Promise<{date?:string|string[];property?:string|string[]}>}){
 const u=await requireUser();if(!scorecardAccess(u))notFound();
 const q=await searchParams;if(Array.isArray(q.date)||Array.isArray(q.property))notFound();
 const db=defaultDb(),m=await getLiveScorecard(u,db,q.date,q.property);if(!m)notFound();
 const runs=await runReceipts(u,db);
 return <LiveScorecard m={m} runs={runs} selected={q.property??"all"}/>;
}
