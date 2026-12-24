// Credential-free staging data contract. Production persistence/adapters are intentionally not connected.
// Records contain only aggregate metrics, never tenant or investor records.
export const METRIC_KEYS = ["paying_households","registered_units","registered_occupied","charges_due","current_paid","unrestricted_cash","obligations_30d","infill_paying","infill_target","infill_cost","noi_actual","noi_budget"] as const;
export type MetricKey = typeof METRIC_KEYS[number];
export type Source = "rm" | "pm_packet" | "accounting" | "plan" | "bank";
export type Observation = {
  source: Source; externalPropertyId: string; externalRecordId: string; key: MetricKey;
  period: string; asOf: string; receivedAt: string; value: number; unit: "count" | "$";
};
export type LinkedObservation = Observation & { propertyId: string };
export type Crosswalk = { source: Source; externalPropertyId: string; propertyId: string; confirmed: boolean };
export type Review = { source: Source; externalRecordId: string; reason: string };
const counts = new Set<MetricKey>(["paying_households","registered_units","registered_occupied","infill_paying","infill_target"]);
const allowedSources: Record<MetricKey, Source[]> = {
  paying_households:["rm","pm_packet"], registered_units:["rm","pm_packet"], registered_occupied:["rm","pm_packet"],
  charges_due:["rm","pm_packet"], current_paid:["rm","pm_packet"], unrestricted_cash:["bank"], obligations_30d:["accounting"],
  infill_paying:["rm","pm_packet"], infill_target:["plan"], infill_cost:["accounting"], noi_actual:["accounting"], noi_budget:["plan"],
};
const isDate = (x:string) => /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x+"T00:00:00Z").toISOString().slice(0,10)===x;
const id = (x:Observation) => JSON.stringify([x.source,x.externalPropertyId,x.externalRecordId,x.key]);
export function ingestObservations(existing: LinkedObservation[], incoming: Observation[], links: Crosswalk[]) {
  const observations = [...existing];const review: Review[]=[]; let unchanged=0;
  const byId = new Map(existing.map(x=>[id(x),x]));
  const fail=(r:Observation,reason:string)=>review.push({source:r.source,externalRecordId:r.externalRecordId,reason});
  for (const r of incoming) {
    if (!METRIC_KEYS.includes(r.key) || !allowedSources[r.key]?.includes(r.source) || !r.externalRecordId ||
      !isDate(r.period) || !isDate(r.asOf) || !isDate(r.receivedAt) || r.asOf>r.receivedAt ||
      !Number.isFinite(r.value) || (counts.has(r.key) ? r.unit!=="count" || !Number.isInteger(r.value) : r.unit!=="$") ||
      (r.value<0 && r.key!=="noi_actual" && r.key!=="noi_budget")) { fail(r,"Invalid observation");continue; }
    const matches=links.filter(l=>l.confirmed && l.source===r.source && l.externalPropertyId===r.externalPropertyId);
    if (matches.length!==1) {fail(r,"Missing or ambiguous confirmed source-ID crosswalk");continue;}
    const propertyId=matches[0]!.propertyId; const k=id(r); const prev=byId.get(k);
    if(prev) {
      const fields: (keyof LinkedObservation)[]=["propertyId","source","externalPropertyId","externalRecordId","key","period","asOf","receivedAt","value","unit"];
      if(fields.every(f=>prev[f]===(f==="propertyId"?propertyId:r[f as keyof Observation]))) {unchanged++;continue;}
      fail(r,"Conflicting source record; retain original and review correction");continue;
    }
    const linked={...r,propertyId}; observations.push(linked); byId.set(k,linked);
  }
  return {observations,review,unchanged};
}
