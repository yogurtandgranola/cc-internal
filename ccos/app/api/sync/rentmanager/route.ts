import { NextResponse } from "next/server";
import { defaultDb } from "@/lib/live-auth";
import { runNativeSync } from "@/lib/connectors/rentmanager-live";
export const maxDuration=60;
export const dynamic="force-dynamic";
// The pre-existing Vercel cron uses its existing secret. No external mutations.
export async function GET(req:Request){
 const secret=process.env.CRON_SECRET;
 if(!secret||req.headers.get("authorization")!==`Bearer ${secret}`)return NextResponse.json({error:"Not allowed"},{status:401});
 try{
  const result=await runNativeSync(defaultDb(),"native_cron");
  return NextResponse.json(result,{status:result.refreshStatus==="partial"?502:200,headers:{"Cache-Control":"no-store"}});
 }catch{return NextResponse.json({error:"Rent Manager refresh failed; check sync receipt"},{status:502});}
}
