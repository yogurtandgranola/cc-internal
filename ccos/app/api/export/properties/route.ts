import { route } from "@/lib/api";
import * as dal from "@/lib/dal";
import {liveProperties} from "@/lib/dal/live-ops";
import {defaultDb} from "@/lib/live-auth";

const cell = (v: unknown) => { const s = String(v ?? ""); return /^[=+\-@]/.test(s) ? `'${s}` : s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s; };
// CSV export uses the same scoped DAL as the UI. Spreadsheet formulas are neutralized.
export const GET = route(async (u) => {
  const live=u.live?await liveProperties(u,defaultDb())??[]:null;
  const rows=live?live.map(p=>[p.name,p.cutoff,p.reportDate??"Unavailable",p.currentRentCashPct??"Unavailable",p.registeredCounts?.occupied??"Unavailable",p.registeredCounts?.registered??"Unavailable",p.registeredCounts?.basis??"Unavailable",p.source??"Unavailable"]):
    dal.listProperties(u).filter(p=>p.financials).map(p=>[p.name,p.financials!.month,p.financials!.occupancy.value?.toFixed(1)??"Unavailable",p.financials!.collections.value?.toFixed(1)??"Unavailable",p.financials!.asOf??"",p.financials!.source??"Not connected"]);
  const headers=live?["property","cutoff","report_date","current_rent_cash_pct","reported_count","registered_units","count_basis","source"]:["property","month","occupancy_pct","current_collections_pct","as_of","source"];
  const csv=[headers,...rows].map(r=>r.map(cell).join(",")).join("\n");
  return new Response(csv, { headers: { "content-type": "text/csv", "content-disposition": "attachment; filename=properties.csv", "Cache-Control": "private, no-store" } });
});
