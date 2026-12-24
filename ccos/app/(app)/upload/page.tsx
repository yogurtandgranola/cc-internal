import {notFound} from "next/navigation";
import Link from "next/link";
import {requireUser} from "@/lib/session";
import {scorecardAccess} from "@/lib/dal/scorecard-live";
import {PageHeader} from "@/components/ui";
export default async function UploadPage(){
 const u=await requireUser();if(!scorecardAccess(u))notFound();
 return <><PageHeader title="Automatic data sync" sub="No manual files or tenant-level records are accepted."/><p className="card p-4 text-sm">The existing morning sync validates original reports and imports verified property-level aggregates only. <Link href="/operations/scorecard">Check reporting health and receipts.</Link></p></>;
}
