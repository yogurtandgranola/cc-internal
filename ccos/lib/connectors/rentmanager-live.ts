// Read-only Rent Manager reader. It only sends GET requests, plus the one sign-in call Rent Manager requires.
// Needs RENTMANAGER_BASE_URL, RENTMANAGER_USERNAME, RENTMANAGER_PASSWORD and RENTMANAGER_LOCATION_ID, set by the owner in Vercel.
// Create a Rent Manager user with read-only rights for this. Never paste its password in chat.
import { SEED_PROPERTIES } from "../seed-properties";
import type { Db } from "../live-auth";
import { nyDate, rentCashByProperty, type RentCharge, type PaymentEvidence, type RentResult } from "../scorecard-live-metrics";
import { appendSnapshot } from "../dal/scorecard-live-write";
import { startRun, finishRun, type RunSource } from "../dal/sync-runs";
import { controlledAt, privateCatalog } from "../scorecard-registry";

type Env = Record<string, string | undefined>;
export type RmProperty = { pmId: number; name: string; units: number; occupied: number; owed: number | null; rent?: RentResult };

export const rentManagerConfigured = (e: Env = process.env) =>
  Boolean(e.RENTMANAGER_BASE_URL && e.RENTMANAGER_USERNAME && e.RENTMANAGER_PASSWORD && e.RENTMANAGER_LOCATION_ID);

const RM_IDS: Record<number,string> = {7:"1920-mhc",12:"caddo-valley-rv",13:"deerfield-mhc",10:"fortescue-park",11:"lincoln-park",4:"redwood-court-mhc",3:"shady-acres-mhc",14:"springhill-mhc",6:"sunflower-estates"};
export const propertyForRmId=(id:number)=>RM_IDS[id]??null;
export const nativePropertyIds=()=>Object.values(RM_IDS);
const norm = (s: string) => s.toLowerCase().replace(/,|\bllc\b|\bh\b|\bmh\/rv\b|\bmhc\b|\bmhp\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
export function matchProperty(rmName: string): string | null {
  const n = norm(rmName);
  const hit = SEED_PROPERTIES.find((p) => norm(p.name) === n);
  if(n==="lincoln park")return "lincoln-park";
  return n && hit ? hit.id : null;
}

async function token(f: typeof fetch, e: Env): Promise<string> {
  const res = await f(`${e.RENTMANAGER_BASE_URL}/Authentication/AuthorizeUser`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ Username: e.RENTMANAGER_USERNAME, Password: e.RENTMANAGER_PASSWORD, LocationID: Number(e.RENTMANAGER_LOCATION_ID) }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Rent Manager sign-in failed (${res.status})`);
  const t = await res.json();
  if (typeof t !== "string" || !t) throw new Error("Rent Manager sign-in gave no token");
  return t;
}
async function getAll<T>(f: typeof fetch, e: Env, tok: string, path: string, query: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page < 60; page++) {
    const res = await f(`${e.RENTMANAGER_BASE_URL}/${path}?${query}&pagesize=1000&pagenumber=${page}`, { headers: { "X-RM12Api-ApiToken": tok }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Rent Manager ${path} failed (${res.status})`);
    const rows = (await res.json()) as T[];
    if(!Array.isArray(rows))throw new Error("Rent Manager did not return an array");
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
  throw new Error("Rent Manager pagination limit exceeded");
}

type OpenCharge = { AccountID: number; Amount: number; AmountAllocated: number; TransactionDate?: string };
type OpenPayment = { AccountID: number; Amount: number; AmountAllocated: number; ReversalDate?: string | null };

// Same method as the Rent Manager connector: per current tenant, open charges due today or earlier, minus unapplied payments.
// Residents who owe count toward "owed". Residents with credits do not offset them.
export function owedByProperty(tenants: { TenantID: number; PropertyID: number }[], charges: OpenCharge[], payments: OpenPayment[], today: string): Map<number, number> {
  const bal = new Map<number, number>();
  for (const c of charges) {
    if ((c.TransactionDate ?? "").slice(0, 10) > today) continue;
    const open = (Number(c.Amount) || 0) - (Number(c.AmountAllocated) || 0);
    if (open > 0.005) bal.set(c.AccountID, (bal.get(c.AccountID) ?? 0) + open);
  }
  for (const p of payments) {
    if (p.ReversalDate) continue;
    const unapplied = (Number(p.Amount) || 0) - (Number(p.AmountAllocated) || 0);
    if (unapplied > 0.005) bal.set(p.AccountID, (bal.get(p.AccountID) ?? 0) - unapplied);
  }
  const out = new Map<number, number>();
  for (const t of tenants) {
    const b = bal.get(t.TenantID) ?? 0;
    if (b > 0.005) out.set(t.PropertyID, (out.get(t.PropertyID) ?? 0) + b);
  }
  return out;
}

export async function fetchOccupancy(f: typeof fetch = fetch, e: Env = process.env, now = new Date()): Promise<RmProperty[]> {
  const tok = await token(f, e);
  const props = await getAll<{ PropertyID: number; Name: string; IsActive: boolean }>(f, e, tok, "Properties", "fields=PropertyID,Name,IsActive");
  const units = await getAll<{ UnitID: number; PropertyID: number }>(f, e, tok, "Units", "fields=UnitID,PropertyID");
  const tenants = await getAll<{ TenantID: number; PropertyID: number; Status: string }>(f, e, tok, "Tenants", "fields=TenantID,PropertyID,Status&filters=Status,eq,Current");
  // A duplicate or malformed source row must not silently inflate registered counts or delinquency.
  if(new Set(props.map(p=>p.PropertyID)).size!==props.length||
     units.some(u=>!Number.isInteger(u.UnitID)||!Number.isInteger(u.PropertyID))||new Set(units.map(u=>u.UnitID)).size!==units.length||
     tenants.some(t=>!Number.isInteger(t.TenantID)||!Number.isInteger(t.PropertyID)||t.Status!=="Current")||new Set(tenants.map(t=>t.TenantID)).size!==tenants.length)throw new Error("Source identity mismatch");
  // If balances cannot be independently calculated, the current observation remains unavailable.
  let owed: Map<number, number> | null = null;
  try {
    const open = "filters=IsFullyAllocated,eq,false";
    const charges = await getAll<OpenCharge>(f, e, tok, "Charges", `fields=AccountID,Amount,AmountAllocated,TransactionDate&${open}`);
    const payments = await getAll<OpenPayment>(f, e, tok, "Payments", `fields=AccountID,Amount,AmountAllocated,ReversalDate&${open}`);
    if(charges.some(c=>!Number.isInteger(c.AccountID)||!Number.isFinite(c.Amount)||!Number.isFinite(c.AmountAllocated)||typeof c.TransactionDate!=="string")||
       payments.some(p=>!Number.isInteger(p.AccountID)||!Number.isFinite(p.Amount)||!Number.isFinite(p.AmountAllocated)))throw new Error("Malformed balance source");
    owed = owedByProperty(tenants, charges, payments, nyDate(now));
  } catch { owed = null; }
  let rent: Map<number,RentResult> | null=null;
  try {
    const day=nyDate(now), month=day.slice(0,7)+"-01";
    const rentCharges=await getAll<RentCharge>(f,e,tok,"Charges",`fields=ChargeID,AccountID,PropertyID,UnitID,ChargeTypeID,Amount,TransactionDate,Allocations&embed=Allocations&filters=TransactionDate,ge,${month};TransactionDate,le,${day}`);
    const payments=await getAll<PaymentEvidence>(f,e,tok,"Payments","fields=PaymentID,TransactionDate,ReversalDate");
    rent=new Map(props.map(p=>[p.PropertyID,rentCashByProperty(p.PropertyID,rentCharges,payments,tenants,day)]));
  } catch { /* Occupancy still succeeds; cash metric remains unavailable if source detail is inaccessible. */ }
  return props.filter((p) => p.IsActive).map((p) => ({
    pmId: p.PropertyID, name: p.Name,
    units: units.filter((u) => u.PropertyID === p.PropertyID).length,
    occupied: tenants.filter((t) => t.PropertyID === p.PropertyID).length,
    owed: owed ? Math.round((owed.get(p.PropertyID) ?? 0) * 100) / 100 : null,
    rent: rent?.get(p.PropertyID),
  })).filter((p) => p.units > 0);
}

// Verify precisely the known native IDs, not just a total count. Only live observations count.
export async function nativeCoverage(q:Db["query"],date:string){
 const rows=await q<{property_id:string;rent_due:string|null;rent_cash:string|null;cash_paid_units:number|null;registered_occupied:number|null;registered_units:number|null;gross_delinquency:string|null}>(
  `select property_id,rent_due::text,rent_cash::text,cash_paid_units,registered_occupied,registered_units,gross_delinquency::text from public.scorecard_snapshots
   where source='rm_live' and report_date=$1 and property_id=any($2::text[])`,[date,nativePropertyIds()]);
 return {processed:rows.length,missingCash:rows.filter(r=>r.rent_due==null||r.rent_cash==null||r.cash_paid_units==null).length,
  missingCounts:rows.filter(r=>r.registered_occupied==null||r.registered_units==null).length,missingBalance:rows.filter(r=>r.gross_delinquency==null).length};
}
// Preserve legacy rows for audit, but make the verified daily snapshot the only live read path.
// Source fetch is outside the DB transaction. A failed write cannot leave a half-written run.
export async function syncOccupancy(db: Db, f: typeof fetch = fetch, e: Env = process.env, now = new Date()) {
 const rows = await fetchOccupancy(f, e, now);
 const date=nyDate(now),month=date.slice(0,7)+"-01",catalog=privateCatalog(e.SCORECARD_PROPERTY_CATALOG,date);
 if(new Set(rows.map(r=>r.pmId)).size!==rows.length)throw new Error("Duplicate source property");
 return db.tx(async q=>{
  await q("select pg_advisory_xact_lock(hashtext('scorecard-native:'||$1))",[date]);
  const known=new Set((await q<{id:string}>("select id from public.properties where status='owned'")).map(r=>r.id));
  let inserted=0,unchanged=0;const unmatched:string[]=[];
  for(const r of rows){
   const id=propertyForRmId(r.pmId);
   if(!id||!known.has(id)||!controlledAt(id,date,catalog)){unmatched.push(r.name);continue;}
   const countValid=Number.isInteger(r.occupied)&&Number.isInteger(r.units)&&r.occupied>=0&&r.occupied<=r.units&&r.units>0;
   const wrote=await appendSnapshot({query:q},{propertyId:id,source:"rm_live",date,month,received:now.toISOString(),
    occupied:countValid?r.occupied:null,units:countValid?r.units:null,owed:r.owed,rentDue:r.rent?.due,rentCash:r.rent?.cash,
    paidUnits:countValid&&r.rent?.paidUnits!=null&&r.rent.paidUnits<=r.occupied?r.rent.paidUnits:null,qualityNote:countValid?null:"count_conflict"});
   if(!wrote.length){unchanged++;continue;}
   inserted++;
   // Old compatibility table cannot change on replay, and never drives live decisions.
   if(countValid)await q(`insert into public.property_period_metrics (property_id,month,occupied_sites,rentable_sites,delinquent_balance,source,as_of)
    values ($1,$2,$3,$4,$5,'Rent Manager',$6)
    on conflict (property_id,month) do update set occupied_sites=excluded.occupied_sites,rentable_sites=excluded.rentable_sites,
    delinquent_balance=excluded.delinquent_balance,source=excluded.source,as_of=excluded.as_of`,
    [id,month,r.occupied,r.units,r.owed,now.toISOString()]);
  }
  return {saved:inserted+unchanged,inserted,unchanged,unmatched};
 });
}
// All automatic callers use the same receipt and catch-up path. No additional cron is created.
export async function runNativeSync(db:Db,source:Exclude<RunSource,"aggregate_import">,f:typeof fetch=fetch,e:Env=process.env,now=new Date()){
 const date=nyDate(now),expected=nativePropertyIds().length,id=await startRun(db.query,source,date,expected);
 try{
  const before=await nativeCoverage(db.query,date);
  if(before.processed===expected){
   await finishRun(db.query,id,"already_captured",{...before,unchanged:before.processed});
   return {refreshStatus:"already_captured" as const,saved:before.processed,inserted:0,unchanged:before.processed,unmatchedCount:0,...before,expected};
  }
  if(!rentManagerConfigured(e))throw new Error("Not configured");
  const r=await syncOccupancy(db,f,e,now);
  const coverage=await nativeCoverage(db.query,date);
  const complete=coverage.processed===expected&&r.unmatched.length===0;
  await finishRun(db.query,id,complete?"complete":"partial",{...coverage,inserted:r.inserted,unchanged:r.unchanged,unmatched:r.unmatched.length});
  return {refreshStatus:complete?"captured" as const:"partial" as const,saved:coverage.processed,inserted:r.inserted,unchanged:r.unchanged,unmatchedCount:r.unmatched.length,...coverage,expected};
 }catch{
  await finishRun(db.query,id,"failed").catch(()=>{ /* An unfinished receipt is visible and detected by the next run. */ });
  throw new Error("Native refresh failed");
 }
}
