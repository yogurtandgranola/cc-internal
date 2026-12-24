import {route} from "@/lib/api";
import * as dal from "@/lib/dal";
import {liveProperties} from "@/lib/dal/live-ops";
import {defaultDb} from "@/lib/live-auth";
export const GET=route(async u=>({properties:u.live?await liveProperties(u,defaultDb())??[]:dal.listProperties(u)}));
