"use server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { can } from "@/lib/authz";
import { defaultDb } from "@/lib/live-auth";
import { runNativeSync } from "@/lib/connectors/rentmanager-live";

export type RefreshState = { ok?: string; error?: string } | undefined;

// Same refresh the daily job runs. Owner and operations manager only. Read-only against Rent Manager.
export async function refreshRentManagerAction(): Promise<RefreshState> {
  const user = await getCurrentUser();
  if (!user || !user.live || user.mustChangePassword || !can(user, "upload_data")) return { error: "You do not have permission to refresh." };
  try {
    const r=await runNativeSync(defaultDb(),"native_manual");
    revalidatePath("/operations/scorecard");revalidatePath("/operations");revalidatePath("/");
    if(r.refreshStatus==="partial")return {error:`Only ${r.saved} of ${r.expected} expected properties captured. Automatic monitoring will check the source.`};
    return {ok:`${r.saved} properties captured; ${r.inserted} new daily observations, ${r.unchanged} unchanged.`};
  }catch{return {error:"Could not refresh. The sync receipt records the failure."};}
}
