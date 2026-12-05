import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

// Cheap check used before loading data: is the session cookie present and valid? No database call.
export async function GET() {
  const s = await getSession();
  const build = (process.env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 7);
  return s ? Response.json({ ok: true, build }) : Response.json({ error: "ยังไม่ได้เข้าสู่ระบบ" }, { status: 401 });
}
