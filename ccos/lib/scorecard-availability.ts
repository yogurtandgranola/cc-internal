// Reporting cadence is an availability rule, not a performance target.
// One day of grace for native reports and one day after the seven-day PM cadence.
// A first packet with no established observed cadence is pending, not a failed run.
export type Cadence="daily"|"weekly"|"unknown";
export type Availability="current"|"on_cadence"|"late"|"awaiting_first"|"unverified";
export function reportAvailability(date:string,latest:string|null,cadence:Cadence):Availability{
 if(!latest)return cadence==="daily"?"late":"awaiting_first";
 const age=(Date.parse(date+"T00:00:00Z")-Date.parse(latest+"T00:00:00Z"))/86400000;
 if(age===0)return "current";
 if(!Number.isFinite(age)||age<0||cadence==="unknown")return "unverified";
 return age<=(cadence==="daily"?1:8)?"on_cadence":"late";
}
export const availabilityText:Record<Availability,string>={current:"Current",on_cadence:"On cadence",late:"Report overdue",awaiting_first:"Awaiting first report",unverified:"Cadence unverified"};
// Accept only exact links from existing source references. Never construct a link from arbitrary free text.
export function evidenceLink(ref:string|null|undefined){
 if(!ref)return null;
 const [kind,id,...rest]=ref.split(":");if(rest.length||!id)return null;
 if(kind==="gmail"&&/^[a-f0-9]{16,32}$/i.test(id))return "https://mail.google.com/mail/u/0/#all/"+id;
 if(kind==="drive"&&/^[a-zA-Z0-9_-]{15,100}$/.test(id))return "https://drive.google.com/open?id="+id;
 if(kind==="notion"&&/^[a-f0-9]{32}$/i.test(id))return "https://app.notion.com/p/"+id;
 if(kind==="asana"&&/^\d{10,24}$/.test(id))return "https://app.asana.com/0/0/"+id;
 return null;
}
export function verifiedToolLink(raw:unknown,host:string){
 if(typeof raw!=="string")return null;
 try{const url=new URL(raw);return url.protocol==="https:"&&url.hostname===host&&!url.username&&!url.password?url.href:null;}catch{return null;}
}
