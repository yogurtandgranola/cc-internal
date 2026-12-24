import Link from "next/link";
import type {getScopedLiveScorecard} from "@/lib/dal/scorecard-live";
import type {RunReceipt} from "@/lib/dal/sync-runs";
import {availabilityText,evidenceLink} from "@/lib/scorecard-availability";
import {Badge,Empty,PageHeader} from "@/components/ui";
import {money,pct} from "@/lib/format";
type Model=NonNullable<Awaited<ReturnType<typeof getScopedLiveScorecard>>>;
type Row=Model["rows"][number];
const count=(v:number|null|undefined)=>v==null?"Unavailable":String(v);
const difference=(v:number|null)=>v==null?"Unavailable":v>0?"+"+v:String(v);
const source=(v:string)=>v==="rm_live"?"Rent Manager API":v==="rm_weekly_packet"?"Weekly PM packet":v==="rm_snapshot_upload"?"Uploaded report":"Recorded legacy report";
const asanaOps="https://app.asana.com/0/1212008883960421/list";
const url=(property:string,date:string)=>"/operations/scorecard?property="+encodeURIComponent(property)+"&date="+encodeURIComponent(date);
const observed=(r:Row)=>r.latest?.report_date??"Not received";
const statusTone=(s:Row["availability"])=>s==="current"||s==="on_cadence"?"good":s==="late"?"bad":"muted";
function Evidence({sourceRef}:{sourceRef:string|null|undefined}){
 const href=evidenceLink(sourceRef);
 return href?<a href={href} target="_blank" rel="noopener noreferrer">Open original source</a>:<span className="muted">{sourceRef?"Recorded source reference":"Native or legacy observation"}</span>;
}
function Tools({r}:{r:Row}){
 return <span className="flex flex-wrap gap-2 text-xs">{r.manual?<a href={r.manual} target="_blank" rel="noopener noreferrer">Property plan / manual</a>:null}{r.asana?<a href={r.asana} target="_blank" rel="noopener noreferrer">Property tasks</a>:null}</span>;
}
function ReportCounts({r}:{r:Row}){
 const x=r.latest;
 if(!x)return <span className="muted">Unavailable</span>;
 if(x.quality_note==="count_conflict"||x.quality_note==="denominator_unverified"||x.registered_occupied==null||x.registered_units==null)return <><span>Unavailable</span><div className="muted text-xs">{x.quality_note==="count_conflict"?"Conflicting counts":"Denominator not verified"}</div></>;
 return <><span className="font-medium">{x.registered_occupied} / {x.registered_units}</span><div className="muted text-xs">{x.source==="rm_live"?"Current accounts / registered units":"Reported registered counts"}</div></>;
}
function RentCash({r,cutoff}:{r:Row;cutoff:string}){
 if(r.collections.value!==null)return <><span className="font-semibold">{pct(r.collections.value)}</span><div className="muted text-xs">{money(r.rentCash)} / {money(r.rentDue)} · {cutoff}</div></>;
 if(r.historicalRent!==null&&r.latest?.report_date!==cutoff)return <><span>{pct(r.historicalRent)}</span><div className="muted text-xs">Prior observation · {observed(r)}</div></>;
 return <><span>Unavailable</span><div className="muted text-xs">Allocated current rent cash not verified</div></>;
}
function ReceiptPanel({runs}:{runs:RunReceipt[]}){
 const native=runs.find(r=>r.source==="native_cron"),latest=runs.find(r=>r.source!=="aggregate_import"),imported=runs.find(r=>r.source==="aggregate_import");
 const short=(r:RunReceipt|undefined)=>!r?"No receipt recorded yet":r.status==="running"?"Started; completion not recorded":r.status==="already_captured"?`${r.processed}/${r.expected} already captured`:r.status==="complete"?`${r.processed}/${r.expected} processed · ${r.inserted} new`:r.status==="conflict"?"Conflicting observations quarantined":r.status==="partial"?`Partial · ${r.processed}/${r.expected} captured`:"Failed";
 return <details className="card p-4 mt-5"><summary className="cursor-pointer font-semibold">Data sync &amp; audit trail</summary>
 <div className="grid gap-3 mt-3 md:grid-cols-3">{[["Scheduled native cron",native],["Latest native attempt",latest],["Latest aggregate import",imported]].map(([label,r])=>{const receipt=r as RunReceipt|undefined;return <div key={String(label)}><div className="muted text-xs">{String(label)}</div><p className="font-medium">{short(receipt)}</p><p className="muted text-xs">{receipt?.report_date??"Not yet verified"}</p></div>;})}</div>
 <p className="muted text-xs mt-3">A snapshot shows stored data; only a scheduled receipt proves a cron invocation. Missing optional metrics remain missing. The existing morning catch-up checks incomplete native coverage.</p>
 {runs.length?<div className="overflow-x-auto mt-3"><table className="t"><thead><tr><th>Job</th><th>Date</th><th>Status</th><th>New / unchanged</th><th>Missing cash / counts / balance</th><th>Conflicts / unmatched</th></tr></thead><tbody>{runs.slice(0,12).map((r,i)=><tr key={i}><td>{r.source.replaceAll("_"," ")}</td><td>{r.report_date}</td><td>{short(r)}</td><td>{r.inserted} / {r.unchanged}</td><td>{r.source==="aggregate_import"?"Not applicable":`${r.missing_cash} / ${r.missing_counts} / ${r.missing_balance}`}</td><td>{r.conflicts} / {r.unmatched}</td></tr>)}</tbody></table></div>:null}
 </details>;
}
function OperatingSignals({m}:{m:Model}){
 const signals=m.rows.flatMap(r=>{
  const list:{id:string;title:string;detail:string;rank:number}[]=[];
  if(r.headroom.value!=null&&r.headroom.value<0)list.push({id:"cash",title:"30-day cash shortfall",detail:`${money(-r.headroom.value)} below verified commitments at ${m.cutoff}. Review cash and commitments.`,rank:1});
  if(r.noi.value!=null&&r.actual!=null&&r.budget!=null&&r.noi.value<95)list.push({id:"noi",title:"NOI below approved budget",detail:`${money(r.actual-r.budget)} variance over three closed months. Review actuals and approved plan.`,rank:2});
  if(r.infill!=null&&r.target!=null&&r.infill<r.target)list.push({id:"infill",title:"Paying infill below approved target",detail:`${r.infill} of ${r.target} verified placements at ${m.cutoff}. Check the existing infill plan.`,rank:3});
  return list.map(x=>({...x,r}));
 }).sort((a,b)=>a.rank-b.rank||a.r.name.localeCompare(b.r.name));
 return <section className="card p-4" aria-labelledby="attention"><h2 id="attention" className="font-semibold text-lg">Needs attention</h2>
 <p className="muted text-xs mt-1">Verified financial exceptions only. Do not interpret incomplete coverage as all clear.</p>
 {signals.length?<ul className="mt-3 divide-y">{signals.slice(0,5).map(x=><li key={x.r.id+x.id} className="py-3"><div className="flex flex-wrap gap-2"><Badge tone="bad">Review</Badge><Link className="font-semibold" href={url(x.r.id,m.cutoff)}>{x.r.name}</Link><span>{x.title}</span></div><p className="text-sm mt-1">{x.detail}</p><Tools r={x.r}/></li>)}</ul>:<p className="mt-3 text-sm">No exception proven by the available approved-target and cash evidence at this cutoff.</p>}
 {signals.length>5?<details className="mt-2 text-sm"><summary>{signals.length-5} more verified exceptions</summary><ul>{signals.slice(5).map(x=><li key={x.r.id+x.id}><Link href={url(x.r.id,m.cutoff)}>{x.r.name}</Link>: {x.title} · {x.detail}</li>)}</ul></details>:null}
 <div className="mt-3 text-sm"><a href={asanaOps} target="_blank" rel="noopener noreferrer">Open existing Operations tasks in Asana</a></div>
 </section>;
}
function DataQuality({m}:{m:Model}){
 const late=m.rows.filter(r=>r.availability==="late"),awaiting=m.rows.filter(r=>r.availability==="awaiting_first"),conflicted=m.rows.filter(r=>r.latest?.quality_note==="count_conflict"||r.latest?.quality_note==="denominator_unverified");
 const onTime=m.rows.filter(r=>r.availability==="current"||r.availability==="on_cadence");
 return <section className="card p-4" aria-labelledby="quality"><h2 id="quality" className="font-semibold text-lg">Reporting health</h2><div className="mt-2 flex flex-wrap gap-2"><Badge tone="good">{onTime.length}/{m.rows.length} on cadence</Badge>{late.length?<Badge tone="bad">{late.length} overdue</Badge>:null}{awaiting.length?<Badge tone="muted">{awaiting.length} first report pending</Badge>:null}{conflicted.length?<Badge tone="warn">{conflicted.length} count issues</Badge>:null}</div>
 <ul className="mt-3 space-y-2 text-sm">{late.map(r=><li key={r.id}><Link href={m.management?url(r.id,m.cutoff):"/operations/"+r.id}>{r.name}</Link>: report overdue (last {observed(r)})</li>)}{conflicted.map(r=><li key={r.id+"counts"}><Link href={m.management?url(r.id,m.cutoff):"/operations/"+r.id}>{r.name}</Link>: disputed or unverified counts withheld</li>)}</ul>
 {awaiting.length?<details className="mt-2 text-sm"><summary>Awaiting an original report ({awaiting.length})</summary><ul>{awaiting.map(r=><li key={r.id}>{r.name}</li>)}</ul></details>:null}
 {m.management?<details className="mt-3 text-sm"><summary>Evidence coverage &amp; missing metrics</summary><ul className="mt-2 space-y-1"><li>Allocated rent cash at cutoff: {m.summary.collections.covered}/{m.rows.length}</li><li>Closed NOI history: {m.rows.filter(r=>r.latestNoi).length}/{m.rows.length}</li><li>Matched three-month actual &amp; approved budget: {m.summary.noi.covered}/{m.rows.length}</li><li>Cash &amp; complete 30-day obligations: {m.summary.cash.covered}/{m.rows.length}</li><li>Verified paying infill &amp; target: {m.summary.infill.covered}/{m.rows.length}</li></ul></details>:null}
 <p className="muted text-xs mt-3">Native: daily, with one-day grace. PM: weekly, with one-day grace once reporting begins. First packets and unverified metrics are monitored separately; no unsupported performance grades.</p>
 </section>;
}
function PropertyTable({m}:{m:Model}){
 return <section className="mt-6" aria-labelledby="properties"><h2 id="properties" className="text-lg font-semibold mb-2">Properties</h2>
 {m.rows.length?<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="property-table">{m.rows.map(r=><article className="card p-4" key={r.id}>
 <div className="flex items-start justify-between gap-2"><Link className="font-semibold text-base" href={m.management?url(r.id,m.cutoff):"/operations/"+r.id}>{r.name}</Link><Badge tone={statusTone(r.availability)}>{availabilityText[r.availability]}</Badge></div>
 <p className="muted text-xs mt-1">{r.latest?`${source(r.latest.source)} · ${observed(r)} · received ${new Date(r.latest.received_at).toLocaleDateString("en-US",{timeZone:"America/New_York"})}`:"No verified report received"}</p>
 <dl className="grid grid-cols-2 gap-3 mt-4 text-sm"><div><dt className="muted text-xs">Current rent cash</dt><dd><RentCash r={r} cutoff={m.cutoff}/></dd></div><div><dt className="muted text-xs">Registered inventory proxy</dt><dd><ReportCounts r={r}/></dd></div>
 {m.management?<><div><dt className="muted text-xs">Latest closed NOI</dt><dd>{money(r.latestNoi?Number(r.latestNoi.value):null)}<div className="muted text-xs">{r.latestNoi?.period.slice(0,7)??"No verified closed period"}</div></dd></div><div><dt className="muted text-xs">3-month NOI / budget</dt><dd>{pct(r.noi.value)}<div className="muted text-xs">Actual {money(r.actual)} · Budget {money(r.budget)}</div></dd></div></>:null}
 </dl>
 <details className="mt-3 text-sm"><summary className="cursor-pointer">More metrics{m.management?" & sources":""}</summary><dl className="grid grid-cols-2 gap-3 mt-3">
 <div><dt className="muted text-xs">{r.paidBasis==="verified_paying_households"?"Verified paying households":"Fully cash-paid billed units"}</dt><dd>{count(r.paid)}<div className="muted text-xs">7-day comparable change: {difference(r.change.value)}</div></dd></div>
 <div><dt className="muted text-xs">{r.latest?.source==="rm_live"?"Gross RM delinquency":"Reported balance"}</dt><dd>{money(r.latest?.gross_delinquency==null?null:Number(r.latest.gross_delinquency))}</dd></div>
 {r.latest?.reported_charges!=null&&r.latest?.reported_paid!=null?<div className="col-span-2"><dt className="muted text-xs">Reported paid / charged (not allocated current rent cash)</dt><dd>{money(Number(r.latest.reported_paid))} / {money(Number(r.latest.reported_charges))}</dd></div>:null}
 {m.management?<><div><dt className="muted text-xs">Cash headroom</dt><dd>{money(r.headroom.value)}</dd></div><div><dt className="muted text-xs">Paying infill / target</dt><dd>{count(r.infill)} / {count(r.target)}</dd></div><div><dt className="muted text-xs">Trailing 12 months NOI</dt><dd>{money(r.ttm)}<div className="muted text-xs">{r.ttmMonths}/12 contiguous-window months · through {r.latestNoi?.period.slice(0,7)??"unavailable"}</div></dd></div></>:null}
 </dl>{m.management?<div className="mt-3 space-y-1 text-xs"><Evidence sourceRef={r.latest?.evidence_ref}/>{r.latestNoi?<p>Closed accounting {r.latestNoi.period.slice(0,7)} · as of {r.latestNoi.as_of} · <Evidence sourceRef={r.latestNoi.source_ref}/></p>:null}{r.evidence.map((e,i)=><p key={i}>{e.metric.replaceAll("_"," ")} · {e.period} · as of {e.as_of} · <Evidence sourceRef={e.source_ref}/></p>)}<Tools r={r}/></div>:null}</details>
 {m.management?<div className="mt-3 border-t pt-2" style={{borderColor:"var(--line)"}}><Tools r={r}/><Link className="text-xs" href={url(r.id,m.cutoff)}>View property history</Link></div>:null}
 </article>)}</div>:<Empty title="No operating properties at this cutoff">Data before verified control is excluded.</Empty>}
 </section>;
}
export function LiveScorecard({m,runs=[],selected="all"}:{m:Model;runs?:RunReceipt[];selected?:string}){
 const s=m.summary,full=m.management,coverage=(n:number)=>`${n}/${s.total} properties at cutoff`;
 const cards=[{label:"Current rent cash collected",value:pct(s.collections.value),n:s.collections.covered,detail:"Allocated current rent only; exact-date cohort"},
 {label:"Cash-paid billed units",value:count(s.paid.value),n:s.paid.covered,detail:`Native only · 7-day comparable change ${difference(s.change.value)}`},
 {label:"NOI / approved budget",value:pct(s.noi.value),n:s.noi.covered,detail:"Three closed months, matched actual & budget"},
 {label:"30-day cash headroom",value:money(s.cash.value),n:s.cash.covered,detail:"Unrestricted cash less complete commitments"},
 {label:"Paying infill / target",value:s.infill.value===null?"Unavailable":`${s.infill.value} / ${s.infill.target}`,n:s.infill.covered,detail:"Verified payments & approved target"}];
 return <>
 <PageHeader title={full?"Operations scorecard":"Start here"} sub={selected!=="all"?`Property performance · ${m.cutoff}`:"Verified property performance and exceptions. Read-only; no duplicate task entry."} actions={full?<a className="btn" href={asanaOps} target="_blank" rel="noopener noreferrer">Open Asana</a>:undefined}/>
 {full?<form action="/operations/scorecard" className="card mb-4 flex flex-wrap gap-3 p-3 items-end" aria-label="Scorecard filters">
 <label className="flex flex-col gap-1 text-xs font-medium">Observation date<select name="date" defaultValue={m.cutoff}>{m.dates.map(d=><option key={d}>{d}</option>)}</select></label>
 <label className="flex flex-col gap-1 text-xs font-medium">Property<select name="property" defaultValue={selected}><option value="all">All operating properties</option>{m.all.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
 <button className="btn btn-primary" type="submit">Apply</button><Link className="btn" href="/operations/scorecard">Reset</Link><span className="muted text-xs ml-auto">{s.total} selected · {m.cutoff} New York</span></form>:null}
 <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{(full?cards:cards.slice(0,2)).map(c=><section key={c.label} className="card p-4"><h2 className="muted text-xs font-semibold">{c.label}</h2><div className="mt-2 text-xl font-semibold mono">{c.value}</div><p className="muted text-xs mt-1">{coverage(c.n)} · {c.detail}</p></section>)}</div>
 <div className={full?"grid gap-3 lg:grid-cols-2 mt-5":"mt-5"}>{full?<OperatingSignals m={m}/>:null}<DataQuality m={m}/></div>
 <PropertyTable m={m}/>
 {full?<><details className="card p-4 mt-6" open={selected!=="all"}><summary className="font-semibold cursor-pointer">Closed monthly NOI &amp; comparable trends</summary><p className="muted text-xs mt-2">Amounts are reported-property subtotals. Month-on-month change compares only identical property IDs with both closed months. No estimates or seller results before control.</p><div className="overflow-x-auto mt-3"><table className="t"><thead><tr><th>Closed month</th><th>Actual NOI subtotal</th><th>Same-cohort change vs prior month</th><th>Matched actual</th><th>Approved budget</th></tr></thead><tbody>{m.monthHistory.map((r,i)=>{const prior=m.monthHistory[i+1],pairs=r.actualSources.flatMap(a=>{const b=prior?.actualSources.find(x=>x.id===a.id);return b?[a.value-b.value]:[];});return <tr key={r.period}><td>{r.period.slice(0,7)}</td><td>{money(r.actual)}<div className="muted text-xs">{r.covered}/{s.total} covered</div>{r.actualSources.length?<details className="text-xs"><summary>Source evidence</summary>{r.actualSources.map(a=><div key={a.id}>{a.name}: {money(a.value)} · {a.asOf} · <Evidence sourceRef={a.ref}/></div>)}</details>:null}</td><td>{money(pairs.length?pairs.reduce((a,b)=>a+b,0):null)}<div className="muted text-xs">{pairs.length} matched</div></td><td>{money(r.matchedActual)}</td><td>{money(r.budget)}<div className="muted text-xs">{r.matched}/{s.total} matched</div></td></tr>;})}</tbody></table></div></details>
 <details className="card p-4 mt-4"><summary className="font-semibold cursor-pointer">26-week observation history</summary><p className="muted text-xs mt-2">Each row is the last observed date in a seven-day window, not a reconstructed weekly total. MTD collections are not comparable across unlike billing days.</p><div className="overflow-x-auto mt-3"><table className="t"><thead><tr><th>Observation</th><th>Registered count proxy</th><th>Rent cash</th><th>Native cash-paid units</th><th>NOI / budget</th><th>Cash headroom</th><th>Infill</th></tr></thead><tbody>{m.history.map(w=><tr key={w.date}><td><Link href={url(selected,w.date)}>{w.date}</Link></td><td>{pct(w.registered.value)}<div className="muted text-xs">{w.registered.covered}/{w.total} · {w.registered.basis}</div></td>{[[pct(w.collections.value),w.collections.covered],[count(w.paid.value),w.paid.covered],[pct(w.noi.value),w.noi.covered],[money(w.cash.value),w.cash.covered],[count(w.infill.value),w.infill.covered]].map(([value,n],i)=><td key={i}>{value}<div className="muted text-xs">{n}/{w.total} covered</div></td>)}</tr>)}</tbody></table></div></details>
 {selected!=="all"?<details className="card p-4 mt-4"><summary className="font-semibold cursor-pointer">Original report history</summary><div className="overflow-x-auto mt-3"><table className="t"><thead><tr><th>Report date</th><th>Source</th><th>Reported counts</th><th>Reported paid / charged (not allocated cash)</th><th>Balance</th><th>Evidence</th></tr></thead><tbody>{m.recorded.map(r=><tr key={r.source+r.report_date}><td>{r.report_date}</td><td>{source(r.source)}</td><td>{r.registered_occupied??"?"}/{r.registered_units??"?"} {r.quality_note==="count_conflict"?"· count conflict":""}</td><td>{money(r.reported_paid===null?null:Number(r.reported_paid))} / {money(r.reported_charges===null?null:Number(r.reported_charges))}</td><td>{money(r.gross_delinquency===null?null:Number(r.gross_delinquency))}</td><td><Evidence sourceRef={r.evidence_ref}/></td></tr>)}</tbody></table>{!m.recorded.length?<p className="text-sm">No verified report received.</p>:null}</div></details>:null}
 {m.onboarding.length?<section className="card p-4 mt-4"><h2 className="font-semibold">Onboarding (excluded from operating totals)</h2><ul className="mt-2 text-sm space-y-2">{m.onboarding.map(p=><li key={p.id}><a href={p.manual} target="_blank" rel="noopener noreferrer">{p.name}</a> · Closing not confirmed · status verified {p.verifiedSince}</li>)}</ul></section>:null}
 <ReceiptPanel runs={runs}/><p className="muted text-xs mt-4">Registered counts are not licensed, rentable, physical or economic occupancy. Property plans remain in Notion and execution in Asana. This portal does not claim live task status or approved targets without verified evidence.</p></>:null}
 </>;
}
