import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

// Cheap check used before loading data: is the session cookie present and valid? No database call.
export async function GET() {
  const s = await getSession();
  return s ? Response.json({ ok: true }) : Response.json({ error: "ยังไม่ได้เข้าสู่ระบบ" }, { status: 401 });
}
