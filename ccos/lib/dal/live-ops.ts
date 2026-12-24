// Compatibility API DTO. Live callers use the same scorecard engine and exact role scope.
import type {SessionUser} from "../authz";
import type {Db} from "../live-auth";
import {getScopedLiveScorecard} from "./scorecard-live";
export async function liveProperties(u:SessionUser,db:Db,id?:string){
 const m=await getScopedLiveScorecard(u,db,undefined,id);
 if(!m)return null;
 return m.rows.map(r=>({
  id:r.id,name:r.name,cutoff:m.cutoff,reportDate:r.latest?.report_date??null,source:r.latest?.source??null,
  reportAvailability:r.availability,registeredCounts:r.latest&&r.latest.quality_note!=="count_conflict"&&r.latest.quality_note!=="denominator_unverified"?{occupied:r.latest.registered_occupied,registered:r.latest.registered_units,basis:r.latest.source==="rm_live"?"current_accounts_vs_registered_units":"reported_registered_counts"}:null,
  currentRentCashPct:r.collections.value,currentRentCash:r.rentCash,currentRentDue:r.rentDue,fullyCashPaidUnits:r.paidBasis==="fully_cash_paid_units"?r.paid:null,
  reportedBalance:r.latest?.gross_delinquency==null?null:Number(r.latest.gross_delinquency),
  ...(m.management?{latestClosedNoi:r.latestNoi?{period:r.latestNoi.period,value:Number(r.latestNoi.value),asOf:r.latestNoi.as_of}:null,threeMonthNoi:r.actual,threeMonthApprovedBudget:r.budget,noiToBudget:r.noi.value,cashHeadroom:r.headroom.value,payingInfill:r.infill,infillTarget:r.target}:{}),
 }));
}
