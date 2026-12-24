import { route } from "@/lib/api";
import { ask } from "@/lib/ai";
import { HttpError } from "@/lib/authz";
import { getStore } from "@/lib/store";
export const POST = route(async (u, req) => {
  if(u.live)throw new HttpError(403,"Live AI not connected");
  const body = (await req.json().catch(() => ({}))) as { question?: string };
  return ask(getStore(), u, String(body.question ?? ""));
});
