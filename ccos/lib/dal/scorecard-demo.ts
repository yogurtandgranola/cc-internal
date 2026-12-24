// All data in this file is invented for the isolated scorecard preview, not Cornell property data.
import { type Crosswalk,type Observation,type MetricKey,type Source,ingestObservations } from "../scorecard-observations";
export const DEMO_PROPERTIES = [
  {id:"demo-harbor",name:"Demo Harbor",stage:"Turnaround",channel:"Direct RM"},
  {id:"demo-meadow",name:"Demo Meadow",stage:"Turnaround",channel:"Direct RM"},
  {id:"demo-birch",name:"Demo Birch",stage:"Stabilized",channel:"Direct RM"},
  {id:"demo-grove",name:"Demo Grove",stage:"Stabilized",channel:"3PM packet"},
] as const;
export const SOURCES:Record<Source,string>={rm:"Synthetic RM rent roll",pm_packet:"Synthetic 3PM packet",accounting:"Synthetic accounting close / obligations",plan:"Synthetic approved-plan example",bank:"Synthetic bank reconciliation"};
export const WEEKS = Array.from({length:13},(_,i)=>new Date(Date.UTC(2026,8,29+i*7)).toISOString().slice(0,10));
const links:Crosswalk[]=DEMO_PROPERTIES.flatMap(p=>(["rm","pm_packet","accounting","plan","bank"] as Source[]).map(source=>({source,externalPropertyId:source+":"+p.id,propertyId:p.id,confirmed:true})));
const records:Observation[]=[];
const add=(p:string,source:Source,key:MetricKey,period:string,asOf:string,receivedAt:string,value:number)=>records.push({source,externalPropertyId:source+":"+p,externalRecordId:`${p}:${key}:${period}`,key,period,asOf,receivedAt,value,unit:["paying_households","registered_units","registered_occupied","infill_paying","infill_target"].includes(key)?"count":"$"});
DEMO_PROPERTIES.forEach((p,j)=>{
  const source:Source=p.channel==="Direct RM"?"rm":"pm_packet";
  for(let m=4;m<=10;m++){
    const month=new Date(Date.UTC(2026,m,1)).toISOString().slice(0,10),end=new Date(Date.UTC(2026,m+1,0)).toISOString().slice(0,10),received=new Date(Date.UTC(2026,m+1,6)).toISOString().slice(0,10);
    // A missing closed month for the third-party case is a deliberate gap.
    if(!(j===3 && m===10)) add(p.id,"accounting","noi_actual",month,end,received,Math.round([4300,7100,11800,8200][j]!*(.88+(m-4)*.025)));
    add(p.id,"plan","noi_budget",month,end,received,[5100,7800,11900,9000][j]!);
  }
  WEEKS.forEach((week,i)=>{
    const sites=[40,90,55,65][j]!, occupied=[30,34,52,57][j]!+Math.floor(i/4),paying=occupied-[2,3,1,1][j]!;
    add(p.id,source,"registered_units",week,week,week,sites);
    add(p.id,source,"registered_occupied",week,week,week,occupied);
    // Missing latest paying count for 3PM: do not substitute registered occupancy.
    if(!(j===3 && i===12)) add(p.id,source,"paying_households",week,week,week,paying);
    const charges=Math.round(paying*[380,390,470,440][j]!);
    add(p.id,source,"charges_due",week,week,week,charges);
    if(!(j===1 && i===12)) add(p.id,source,"current_paid",week,week,week,Math.round(charges*([.89,.90,.965,.95][j]!+i*.003)));
    // Latest bank observation for Grove is deliberately missing; earlier cash cannot be relabeled.
    if(!(j===3 && i===12)) add(p.id,"bank","unrestricted_cash",week,week,week,[22000,36000,55000,40000][j]!+i*450);
    add(p.id,"accounting","obligations_30d",week,week,week,[31000,25000,16000,20000][j]!+i*130);
    const placements=j<2 && i%4===0?1:0;
    add(p.id,source,"infill_paying",week,week,week,placements);
    add(p.id,"plan","infill_target",week,week,week,j<2 && i%4===0?1:0);
    if(placements) add(p.id,"accounting","infill_cost",week,week,week,j===0?18750:22000);
  });
});
export function demoObservations(){return ingestObservations([],records,links);}
