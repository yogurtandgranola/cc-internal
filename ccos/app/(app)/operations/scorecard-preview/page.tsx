import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { previewEnabled, getScorecardPreview, LABELS, TARGETS, METRICS, SOURCES } from "@/lib/dal/scorecard-preview";
import { Badge, Crumbs, PageHeader } from "@/components/ui";
import { kpiText } from "@/lib/format";
import { collectionsGrade } from "@/lib/kpi";

export const dynamic="force-dynamic";
const path="/operations/scorecard-preview";
const dollar=(v:number|null)=>v===null?"Unavailable":v.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0});
const sign=(v:number|null)=>v===null?"Unavailable":v>0?`+${v}`:String(v);
const scalar=(k:string,v:number|null)=>v===null?"Unavailable":k==="cash"?dollar(v):k==="paying"?sign(v):k==="collections"||k==="noi"?v.toFixed(1)+"%":String(v);
function tone(metric:string,value:number|null,denominator:number|null):"good"|"warn"|"bad"|"muted" {
 if(value===null)return "muted";
 if(metric==="noi")return value>=100?"good":value>=95?"warn":"bad";
 if(metric==="cash")return value<0?"bad":"muted";
 if(metric==="collections") {const g=collectionsGrade(value);return value>100?"warn":g==="pass"?"good":g==="watch"?"warn":g==="red"?"bad":"muted";}
 if(metric==="infill")return denominator===null?"muted":value>=denominator?"good":"warn";
 return "muted";
}
function status(metric:string,value:number|null,denominator:number|null){
 const t=tone(metric,value,denominator);
 return value===null?"Unavailable":t==="good"?"On track":t==="warn"?"Watch":t==="bad"?"Action needed":"Review target";
}
function Sparkline({points,label}:{points:{value:number|null;complete:boolean}[];label:string}){
 const values=points.flatMap(p=>p.value===null?[]:[p.value]);
 if(!values.length)return <p className="muted text-xs mt-2">No historical observations</p>;
 const min=Math.min(...values),max=Math.max(...values),range=max-min||1;
 const x=(i:number)=>5+i*150/Math.max(1,points.length-1);
 const y=(v:number)=>35-(v-min)/range*30;
 return <svg className="mt-2 w-full" style={{height:40}} viewBox="0 0 160 40" role="img" aria-label={label+" history; hollow points indicate partial coverage"}>
 {points.map((p,i)=>i>0&&label!=="Current-period collections"&&p.value!==null&&p.complete&&points[i-1]?.complete&&points[i-1]?.value!==null?<line key={"l"+i} x1={x(i-1)} y1={y(points[i-1]!.value!)} x2={x(i)} y2={y(p.value)} stroke="currentColor" strokeWidth="1.5" opacity=".65"/>:null)}
 {points.map((p,i)=>p.value===null?null:<circle key={i} cx={x(i)} cy={y(p.value)} r="2.6" fill={p.complete?"currentColor":"none"} stroke={p.complete?"currentColor":"#b7791f"} strokeWidth="1.5"/>)}
 </svg>;
}
export default async function ScorecardPreviewPage({searchParams}:{searchParams:Promise<{week?:string|string[];property?:string|string[]}>}){
 if(!previewEnabled())notFound();
 const user=await requireUser();
 const q=await searchParams;
 if(Array.isArray(q.week)||Array.isArray(q.property))notFound();
 const model=getScorecardPreview(user,q.week,q.property);
 if(!model)notFound();
 const selected=model.rows.length;
 const exceptions=model.rows.flatMap(r=>METRICS.flatMap(k=>{const m=r.metrics[k];const t=tone(k,m.kpi.value,m.denominator);return m.kpi.value===null||t==="bad"||t==="warn"?[{property:r.name,metric:k,result:m,quality:m.kpi.value===null}]:[];}));
 return <>
 <Crumbs items={[{label:"Home",href:"/"},{label:"Operations",href:"/operations"},{label:"Weekly scorecard preview"}]}/>
 <PageHeader title="Weekly scorecard" sub="Operations · historical performance and decisions"/>
 <div className="card mb-4 p-3 text-sm" role="status" data-testid="preview-warning" style={{borderLeft:"4px solid var(--gold)"}}><strong>Isolated prototype · synthetic data only.</strong> No live systems connected. Figures and targets are examples for review, not Cornell operating results.</div>
 <form action={path} className="card mb-4 flex flex-wrap items-end gap-3 p-3" aria-label="Scorecard filters">
 <label className="flex flex-col gap-1 text-xs font-medium">Week ending<select name="week" defaultValue={model.cutoff}>{[...model.availableDates].reverse().map(d=><option key={d}>{d}</option>)}</select></label>
 <label className="flex flex-col gap-1 text-xs font-medium">Property<select name="property" defaultValue={model.selection}><option value="all">All example properties</option>{model.properties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
 <button className="btn btn-primary" type="submit">Apply</button><Link href={path} className="btn">Reset</Link>
 <span className="muted text-xs ml-auto">Cutoff {model.cutoff} · {selected} example {selected===1?"property":"properties"} · no manual reporting</span>
 </form>
 <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Headline metrics">
 {model.aggregateMetrics.map(m=><section key={m.key} className="card p-4" data-testid={`headline-${m.key}`}>
 <h2 className="muted text-xs font-semibold uppercase tracking-wide">{LABELS[m.key]}</h2>
 <div className="mt-2 text-2xl font-semibold mono">{scalar(m.key,m.kpi.value)}</div>
 <div className="mt-2"><Badge tone={m.covered===m.total?tone(m.key,m.kpi.value,m.denominator):"warn"}>{m.covered}/{m.total} properties · {m.covered===m.total?"Complete":"Partial coverage"}</Badge></div>
 {m.key==="infill"&&m.denominator!==null?<p className="mt-1 text-xs">Example plan: {m.denominator} placements</p>:null}
 <Sparkline label={LABELS[m.key]} points={model.trend.map(w=>{const q=w.metrics.find(v=>v.key===m.key)!;return {value:q.kpi.value,complete:q.covered===q.total};})}/><p className="muted mt-2 text-xs">{TARGETS[m.key]}</p><p className="muted text-xs mt-1">As of {model.cutoff}; {m.key==="noi"?"last 3 closed calendar months":"weekly observation"}</p>
 <details className="mt-2 text-xs"><summary>Formula and inputs</summary><p className="mt-1">{m.kpi.formula}</p><p>Inputs: {m.numerator===null?"Unavailable":m.numerator.toLocaleString()} / {m.denominator===null?"Unavailable":m.denominator.toLocaleString()} (formula determines operation)</p>{m.kpi.reason?<p>{m.kpi.reason}</p>:null}</details>
 </section>)}
 </div>
 <section className="mt-6" aria-labelledby="history"><h2 id="history" className="text-lg font-semibold mb-2">Historical snapshots</h2>
 <p className="muted mb-2 text-xs">Each point retains its own cutoff and covered property count. Partial cohorts are not portfolio totals. Collections are month-to-date at each cutoff, not comparable week-over-week across different billing days (points are not connected). Previous weeks are not overwritten.</p>
 <div className="card overflow-x-auto"><table className="t" data-testid="history-table"><thead><tr><th>Week</th>{METRICS.map(k=><th key={k}>{LABELS[k]}</th>)}</tr></thead><tbody>
 {[...model.trend].reverse().map(w=><tr key={w.week}><td className="mono">{w.week}</td>{w.metrics.map(m=><td key={m.key}><strong>{scalar(m.key,m.kpi.value)}</strong><div className="muted text-xs">{m.covered}/{m.total} covered</div></td>)}</tr>)}
 </tbody></table></div></section>
 <section className="mt-6" aria-labelledby="properties"><h2 id="properties" className="text-lg font-semibold mb-2">Property scorecards</h2>
 <p className="muted text-xs mb-2">Registered occupancy is a context metric, not paying occupancy. Expand each metric to see its formula, date and source-level evidence.</p>
 <div className="card overflow-x-auto"><table className="t" data-testid="scorecard-properties"><thead><tr><th>Property</th><th>Registered occupancy</th>{METRICS.map(k=><th key={k}>{LABELS[k]}</th>)}</tr></thead><tbody>
 {model.rows.map(p=><tr key={p.id}><td><strong>{p.name}</strong><div className="muted">{p.stage} · {p.channel}</div><Link className="text-xs" href={`${path}?week=${model.cutoff}&property=${p.id}`}>View history</Link></td><td>{kpiText(p.registered)}<div className="muted text-xs">{p.registeredOccupied??"?"}/{p.registeredUnits??"?"} registered</div></td>
 {METRICS.map(k=>{const m=p.metrics[k];return <td key={k}><div className="font-semibold">{scalar(k,m.kpi.value)}</div><Badge tone={tone(k,m.kpi.value,m.denominator)}>{status(k,m.kpi.value,m.denominator)}</Badge>{k==="infill"?<div className="muted text-xs">Placement cost {dollar(p.infillCost)}</div>:null}<details className="mt-1 text-xs"><summary>Evidence</summary><p>{m.kpi.formula}</p>{m.reason?<p style={{color:"var(--warn)"}}>{m.reason}</p>:null}{m.evidence.map(e=><p key={e.externalRecordId}>{SOURCES[e.source]} · {e.key} · {e.value.toLocaleString()} {e.unit} · period {e.period} · as of {e.asOf} · received {e.receivedAt}</p>)}</details></td>})}</tr>)}
 </tbody></table></div></section>
 <section className="mt-6" aria-labelledby="exceptions"><h2 id="exceptions" className="text-lg font-semibold mb-2">Weekly readout and exceptions</h2>
 <div className="card p-4"><p className="text-sm mb-3"><strong>{exceptions.filter(e=>!e.quality).length} operating flags</strong> · {exceptions.filter(e=>e.quality).length} data gaps. Interim collection flags are review prompts, not performance grades. Missing inputs require validation, not a performance penalty.</p>
 {exceptions.length===0?<p>No exceptions in this sample.</p>:<ul className="divide-y">{exceptions.map(e=><li className="py-2 flex flex-wrap gap-2 items-baseline text-sm" key={e.property+e.metric}><Badge tone={e.quality?"muted":tone(e.metric,e.result.kpi.value,e.result.denominator)}>{e.quality?"Data gap":"Review"}</Badge><strong>{e.property}</strong><span>{LABELS[e.metric]}: {scalar(e.metric,e.result.kpi.value)}</span><span className="muted text-xs">{e.quality?e.result.reason:"Example exception for operations review; compare approved property target."}</span></li>)}</ul>}
 <p className="muted mt-3 text-xs">Proposed production workflow: link material decisions and commitments to existing Asana tasks and property plans. No external writes or reminders run in this preview.</p></div></section>
 <section className="mt-6 card p-4"><h2 className="font-semibold">Data source status</h2><ul className="mt-2 text-sm">{model.sources.map(s=><li key={s}>{s} <span className="muted">· fixture only</span></li>)}</ul><p className="muted mt-2 text-xs">Review queue: {model.reviewCount} unmapped or conflicting fixture records. Production sources, approvals, persistent storage, and scheduled refreshes are not enabled.</p></section>
 </>;
}
