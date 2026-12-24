import Link from "next/link";
import {notFound} from "next/navigation";
import {requireUser} from "@/lib/session";
import {defaultDb} from "@/lib/live-auth";
import {getLiveScorecard,scorecardAccess} from "@/lib/dal/scorecard-live";
import {Badge,Crumbs,PageHeader} from "@/components/ui";

export const dynamic="force-dynamic";
const path="/operations/scorecard";
const money=(v:number|null)=>v===null?"Unavailable":v.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0});
const pct=(v:number|null)=>v===null?"Unavailable":v.toFixed(1)+"%";
const count=(v:number|null)=>v===null?"Unavailable":String(v);
const delta=(v:number|null)=>v===null?"Unavailable":v>0?"+"+v:String(v);
const source=(v:string)=>v==="rm_live"?"Rent Manager · API":v==="rm_weekly_packet"?"3PM · weekly packet":v==="rm_snapshot_upload"?"Rent Manager · uploaded report":"Previously recorded report";
export default async function Scorecard({searchParams}:{searchParams:Promise<{date?:string|string[];property?:string|string[]}>}){
 const u=await requireUser();if(!scorecardAccess(u))notFound();
 const q=await searchParams;if(Array.isArray(q.date)||Array.isArray(q.property))notFound();
 const m=await getLiveScorecard(u,defaultDb(),q.date,q.property);if(!m)notFound();
 const s=m.summary,coverage=(covered:number)=>`${covered}/${s.total} properties at cutoff`;
 const cards=[
 {title:"NOI vs approved budget",value:pct(s.noi.value),detail:"Three closed months, matched to approved same-period NOI budget.",n:s.noi.covered},
 {title:"Net cash-paid rent units",value:delta(s.change.value),detail:`Fully cash-paid billed units: ${count(s.paid.value)} · ${s.paid.covered}/${s.total} properties. Change vs exactly 7 days earlier within the same billing month.`,n:s.change.covered},
 {title:"Current rent cash collections",value:pct(s.collections.value),detail:"Gross positive LOT, POH and rent charges due through cutoff; cash allocations only. Excludes credits, RTO, prior charges and reversed payments.",n:s.collections.covered},
 {title:"30-day cash headroom",value:money(s.cash.value),detail:"Verified unrestricted cash less complete 30-day commitments.",n:s.cash.covered},
 {title:"Paying infill placements",value:count(s.infill.value),detail:s.infill.target===null?"Verified payment and approved placement target required.":`Target: ${s.infill.target} paying placements`,n:s.infill.covered}
 ];
 return <>
 <Crumbs items={[{label:"Home",href:"/"},{label:"Operations",href:"/operations"},{label:"Scorecard"}]}/>
 <PageHeader title="Operations scorecard" sub="Live property-level performance · read-only sources · actual recorded cutoffs"/>
 <form action={path} className="card mb-4 flex flex-wrap gap-3 p-3 items-end" aria-label="Scorecard filters">
 <label className="flex flex-col gap-1 text-xs font-medium">Observation date<select name="date" defaultValue={m.cutoff}>{m.dates.map(d=><option key={d}>{d}</option>)}</select></label>
 <label className="flex flex-col gap-1 text-xs font-medium">Property<select name="property" defaultValue={q.property??"all"}><option value="all">All registered properties</option>{m.all.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
 <button className="btn btn-primary" type="submit">Apply</button><Link className="btn" href={path}>Reset</Link>
 <span className="muted text-xs ml-auto">Cutoff {m.cutoff} · {s.total} selected of {m.registeredCount} in portal</span></form>
 <p className="card mb-4 p-3 text-sm" role="status">Figures are not estimates. The daily Rent Manager job captures new source records; missing data stays unavailable. Older third-party reports are labeled with their own dates and not counted as same-day portfolio totals.</p>
 <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
 {cards.map(c=><section key={c.title} className="card p-4"><h2 className="muted text-xs font-semibold uppercase tracking-wide">{c.title}</h2><div className="mt-3 text-xl font-semibold mono">{c.value}</div><div className="mt-2"><Badge tone={c.n===s.total&&s.total>0?"good":"warn"}>{coverage(c.n)}</Badge></div><p className="muted mt-2 text-xs">{c.detail}</p></section>)}</div>
 <section className="grid gap-3 md:grid-cols-3 mt-5" aria-label="Supporting metrics">
 <div className="card p-4"><h2 className="muted text-xs uppercase">Registered occupancy</h2><p className="text-2xl font-semibold">{pct(s.registered.value)}</p><p className="muted text-xs">{s.registered.covered?s.registered.occupied+" / "+s.registered.rentable+" registered units · ":""}{coverage(s.registered.covered)}</p></div>
 <div className="card p-4"><h2 className="muted text-xs uppercase">Gross RM delinquency</h2><p className="text-2xl font-semibold">{money(s.owed.value)}</p><p className="muted text-xs">{coverage(s.owed.covered)} · excludes prepaid credits offsetting other tenants.</p></div>
 <div className="card p-4"><h2 className="muted text-xs uppercase">Fully cash-paid rent units</h2><p className="text-2xl font-semibold">{count(s.paid.value)}</p><p className="muted text-xs">{coverage(s.paid.covered)} · distinct currently billed occupied units, not registered occupancy.</p></div></section>
 <section className="mt-6"><h2 className="text-lg font-semibold mb-2">Property scorecards</h2><div className="card overflow-x-auto"><table className="t"><thead><tr><th>Property</th><th>Registered occupancy</th><th>Rent cash collections</th><th>Cash-paid units</th><th>7-day change</th><th>NOI vs budget</th><th>Cash headroom</th><th>Paying infill</th><th>Reported balance</th><th>Source / report date</th></tr></thead><tbody>
 {m.rows.map(r=><tr key={r.id}><td><Link href={path+"?property="+encodeURIComponent(r.id)+"&date="+m.cutoff}>{r.name}</Link></td>
 <td>{pct(r.registered.value)}<div className="muted text-xs">{r.latest?.registered_occupied??"?"}/{r.latest?.registered_units??"?"}</div></td><td>{pct(r.collections.value)}{r.rentDue!=null?<div className="muted text-xs">{money(r.rentCash)} / {money(r.rentDue)}</div>:null}</td><td>{count(r.paid)}</td><td>{delta(r.change.value)}</td>
 <td>{pct(r.noi.value)}{r.actual!==null||r.budget!==null?<div className="muted text-xs mt-1"><div>3-month actual: {money(r.actual)}</div><div>Approved budget: {money(r.budget)}</div></div>:null}</td><td>{money(r.headroom.value)}</td><td>{count(r.placements.value)}{r.target!==null?<div className="muted text-xs">Target {r.target}</div>:null}</td>
 <td>{money(r.latest?.gross_delinquency==null?null:Number(r.latest.gross_delinquency))}</td>
 <td>{r.latest?<><Badge tone={r.exact?"good":"warn"}>{r.latest.report_date}</Badge><div className="muted text-xs">{source(r.latest.source)} · received {new Date(r.latest.received_at).toLocaleDateString("en-US",{timeZone:"America/New_York"})}</div>{r.latest.quality_note?<Badge tone="warn">{r.latest.quality_note==="source_totals_only"?"Reported totals only":r.latest.quality_note==="count_conflict"?"Occupancy conflict":"Unverified denominator"}</Badge>:null}{r.latest.evidence_ref?<div className="muted text-xs">Evidence: {r.latest.evidence_ref}</div>:null}
 {r.latest.reported_charges!=null&&r.latest.reported_paid!=null?<div className="muted text-xs">Reported totals (not verified cash allocations): {money(Number(r.latest.reported_paid))} / {money(Number(r.latest.reported_charges))}</div>:null}</>:<Badge tone="warn">Not received</Badge>}{r.evidence.length?<details className="text-xs mt-1"><summary>Metric sources</summary>{r.evidence.map((e,i)=><p key={i}>{e.metric} · {e.source_kind} · {e.period} · {e.source_ref}</p>)}</details>:null}</td></tr>)}
 </tbody></table></div><p className="muted text-xs mt-2">Registered occupancy and reported balance display the latest known report. Only exact-date inputs are included in headline aggregate coverage. Registered move-ins are not evidence of paid infill.</p></section>
 <section className="mt-6"><h2 className="text-lg font-semibold mb-2">13-week history</h2><p className="muted text-xs mb-2">Last observed date in each seven-day window; no invented historical data. Collections are month-to-date and should not be compared across different billing days.</p><div className="card overflow-x-auto"><table className="t"><thead><tr><th>Observation</th><th>Occupancy</th><th>Cash collections</th><th>Cash-paid units</th><th>Gross RM delinquency</th><th>NOI vs budget</th><th>Cash headroom</th><th>Paying infill</th></tr></thead><tbody>
 {m.history.map(w=><tr key={w.date}><td><Link href={path+"?date="+w.date+"&property="+encodeURIComponent(typeof q.property==="string"?q.property:"all")}>{w.date}</Link></td>{[[pct(w.registered.value),w.registered.covered],[pct(w.collections.value),w.collections.covered],[count(w.paid.value),w.paid.covered],[money(w.owed.value),w.owed.covered],[pct(w.noi.value),w.noi.covered],[money(w.cash.value),w.cash.covered],[count(w.infill.value),w.infill.covered]].map(([v,c],i)=><td key={i}>{v}<div className="muted text-xs">{c}/{w.total} covered</div></td>)}</tr>)}
 </tbody></table>{!m.history.length?<p className="p-4">No recorded observations yet. Daily refresh will start the history.</p>:null}</div></section>
 <section className="card p-4 mt-6"><h2 className="font-semibold">Review priorities</h2><ul className="text-sm mt-2 space-y-2">{m.rows.filter(r=>!r.exact||r.collections.value===null).map(r=><li key={r.id}><Badge tone="warn">Data gap</Badge> {r.name}: {!r.exact?"no same-date report":"cash allocation evidence unavailable"}</li>)}</ul><p className="muted text-xs mt-2">Thresholds and reserve targets are not assumed. Use verified closed accounting, bank obligations and property plans for remaining metrics.</p></section>
 </>;
}
