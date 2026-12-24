import {redirect} from "next/navigation";
import type {SessionUser} from "@/lib/authz";
import {defaultDb} from "@/lib/live-auth";
import {getScopedLiveScorecard,scorecardAccess} from "@/lib/dal/scorecard-live";
import {LiveScorecard} from "@/components/live-scorecard";
import {Empty,PageHeader} from "@/components/ui";
export async function LiveHome({user}:{user:SessionUser}){
 if(scorecardAccess(user))redirect("/operations/scorecard");
 const m=await getScopedLiveScorecard(user,defaultDb());
 if(m)return <LiveScorecard m={m}/>;
 return <><PageHeader title="Start here" sub="Use existing source systems for work outside your property reporting scope."/><Empty title="No financial reporting in your access">Only verified, authorized property records are available. Tasks and other areas remain in their source systems.</Empty></>;
}
