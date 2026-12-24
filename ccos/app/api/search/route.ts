import {route} from "@/lib/api";
import * as dal from "@/lib/dal";
import {liveSearch} from "@/lib/dal/live-search";
import {defaultDb} from "@/lib/live-auth";
export const GET=route(async(u,req)=>{
 const q=new URL(req.url).searchParams.get("q")??"";
 return {hits:u.live?await liveSearch(u,defaultDb(),q):dal.search(u,q)};
});
