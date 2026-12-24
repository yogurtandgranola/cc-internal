import type {SessionUser} from "../authz";
import type {Db} from "../live-auth";
import {liveProperties} from "./live-ops";
export async function liveSearch(u:SessionUser,db:Db,q:string){
 const needle=q.trim().toLowerCase();
 if(needle.length<2)return [];
 const properties=await liveProperties(u,db)??[];
 return properties.filter(p=>p.name.toLowerCase().includes(needle)).map(p=>({type:"Property",id:p.id,title:p.name,href:"/operations/"+encodeURIComponent(p.id),snippet:p.reportDate??"Report not received"})).slice(0,50);
}
