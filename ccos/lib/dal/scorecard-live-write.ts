// Internal portal ingestion only. No external systems are changed.
import type { Db } from "../live-auth";
export type SnapshotInput={propertyId:string;source:"rm_live"|"rm_weekly_packet"|"rm_snapshot_upload";date:string;month:string;received:string;occupied:number|null;units:number|null;owed:number|null;rentDue?:number|null;rentCash?:number|null;paidUnits?:number|null;reportedDue?:number|null;reportedPaid?:number|null;moveIns?:number|null;moveOuts?:number|null;evidenceRef?:string|null;qualityNote?:"count_conflict"|"denominator_unverified"|"source_totals_only"|null};
export async function appendSnapshot(db:Pick<Db,"query">,s:SnapshotInput){
 // First verified snapshot for a source/property/date is immutable. Replays never rewrite history.
 return db.query(`insert into public.scorecard_snapshots
 (property_id,source,report_date,received_at,month,registered_occupied,registered_units,gross_delinquency,rent_due,rent_cash,cash_paid_units,reported_charges,reported_paid,registered_move_ins,registered_move_outs,evidence_ref,quality_note)
 values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
 on conflict (property_id,source,report_date) do nothing returning property_id`,
 [s.propertyId,s.source,s.date,s.received,s.month,s.occupied,s.units,s.owed,s.rentDue??null,s.rentCash??null,s.paidUnits??null,s.reportedDue??null,s.reportedPaid??null,s.moveIns??null,s.moveOuts??null,s.evidenceRef??null,s.qualityNote??null]);
}
