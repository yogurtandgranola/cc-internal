// Source-native aggregate calculations. Raw account/unit/payment IDs are ephemeral, never persisted.
export type CashAllocation={AllocationID:number;PaymentID:number;ChargeID:number;PropertyID:number;UnitID:number;Amount:number;TransactionDate:string;IsCash:boolean;AllocationType:string};
export type RentCharge={ChargeID:number;AccountID:number;PropertyID:number;UnitID:number;ChargeTypeID:number;Amount:number;TransactionDate:string;Allocations?:CashAllocation[]};
export type PaymentEvidence={PaymentID:number;TransactionDate:string;ReversalDate?:string|null};
export type OccupancyTenant={TenantID:number;PropertyID:number;Status:string};
export type RentResult={due:number|null;cash:number|null;paidUnits:number|null;reason:string|null};
export const RENT_TYPES=new Set([2,53,54]); // verified RM descriptions: Rent Charge, Lot Rent, Park Owned Home Monthly Rent. RTO excluded.
export const nyDate=(date:Date)=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(date);
const toCents=(n:number)=>Math.round(n*100);
const unavailable=(reason:string):RentResult=>({due:null,cash:null,paidUnits:null,reason});
// Gross positive billed rent in current calendar month through observation date. Cash allocations only,
// including cash prepaid earlier and allocated against current rent; exclude void/reversed payments and credits.
// Count distinct currently occupied rent-paying units fully cash-covered for all their positive current rent charges.
export function rentCashByProperty(propertyId:number, charges:RentCharge[], payments:PaymentEvidence[], tenants:OccupancyTenant[], date:string):RentResult {
 const month=date.slice(0,7), pay=new Map<number,PaymentEvidence>(), seenCharges=new Set<number>(), seenAlloc=new Set<number>();
 for(const p of payments){if(!Number.isInteger(p.PaymentID)||pay.has(p.PaymentID))return unavailable("Ambiguous payment identifiers");pay.set(p.PaymentID,p);}
 const rows=charges.filter(c=>c.PropertyID===propertyId&&RENT_TYPES.has(c.ChargeTypeID)&&c.TransactionDate?.slice(0,7)===month&&c.TransactionDate.slice(0,10)<=date);
 const current=new Set(tenants.filter(t=>t.PropertyID===propertyId&&t.Status==="Current").map(t=>t.TenantID));
 let due=0,cash=0,unitGap=false;const byUnit=new Map<number,{due:number;paid:number;accounts:Set<number>}>();
 for(const c of rows){
   if(!Number.isFinite(c.Amount)||!Number.isInteger(c.ChargeID)||seenCharges.has(c.ChargeID))return unavailable("Invalid or duplicate rent charge");
   seenCharges.add(c.ChargeID);if(c.Amount<=0)continue;
   if(!Array.isArray(c.Allocations))return unavailable("Cash allocation detail not returned");
   const chargeDue=toCents(c.Amount);let credited=0;
   for(const a of c.Allocations){
     if(!Number.isInteger(a.AllocationID)||seenAlloc.has(a.AllocationID)||a.ChargeID!==c.ChargeID||a.PropertyID!==propertyId||typeof a.IsCash!=="boolean"||!Number.isFinite(a.Amount)||!a.TransactionDate)return unavailable("Unreconciled allocation");
     seenAlloc.add(a.AllocationID);
     // RM can label CreditAllocation as IsCash=true with PaymentID=-1.
     // Credit offsets are not cash payments, even when that source flag is true.
     if(!a.IsCash||a.AllocationType==="CreditAllocation"||a.TransactionDate.slice(0,10)>date)continue;
     if(!["DirectAllocation","PrepayAllocation"].includes(a.AllocationType)||!Number.isInteger(a.PaymentID)||a.PaymentID<=0)return unavailable("Unverified cash allocation type");
     const p=pay.get(a.PaymentID);if(!p||!p.TransactionDate)return unavailable("Payment provenance missing");
     if(p.TransactionDate.slice(0,10)>date||p.ReversalDate)continue;
     credited+=toCents(a.Amount);
   }
   if(credited<0||credited>chargeDue)return unavailable("Cash allocated outside billed rent");
   due+=chargeDue;cash+=credited;
   if(current.has(c.AccountID)){
     if(!Number.isInteger(c.UnitID)||c.UnitID<=0){unitGap=true;continue;}
     const v=byUnit.get(c.UnitID)??{due:0,paid:0,accounts:new Set<number>()};v.due+=chargeDue;v.paid+=credited;v.accounts.add(c.AccountID);byUnit.set(c.UnitID,v);
   }
 }
 if(due===0)return unavailable("No positive current-period rent charges");
 const paidUnits=[...byUnit.values()].filter(x=>x.accounts.size===1&&x.due>0&&x.paid===x.due).length;
 const ambiguous=unitGap||[...byUnit.values()].some(x=>x.accounts.size!==1);
 return {due:due/100,cash:cash/100,paidUnits:ambiguous?null:paidUnits,reason:ambiguous?"Multiple current accounts share a billed unit":null};
}
