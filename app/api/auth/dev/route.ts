import { setSession } from "@/lib/session";
import { handle, HttpError } from "@/lib/game";

// Local testing without LINE: /api/auth/dev?id=tester1 . Disabled unless DEV_LOGIN=1.
export async function GET(req: Request) {
  if (process.env.DEV_LOGIN !== "1") return new Response("Not found", { status: 404 });
  const res = await handle(async () => {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new HttpError(400, "id required");
    await setSession({ lineUserId: `dev-${id}`, displayName: id, pictureUrl: null });
  });
  if (!res.ok) return res;
  return Response.redirect(new URL("/", req.url), 302);
}
