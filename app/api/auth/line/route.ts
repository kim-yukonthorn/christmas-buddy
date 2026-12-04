import { setSession } from "@/lib/session";
import { handle, HttpError } from "@/lib/game";

// Verifies a LIFF ID token with LINE, server-side, then sets our own session cookie.
// We never trust a userId sent from the browser.
export async function POST(req: Request) {
  return handle(async () => {
    const { idToken } = (await req.json()) as { idToken?: string };
    if (!idToken) throw new HttpError(400, "ไม่มี ID token");
    const clientId = process.env.LINE_LOGIN_CHANNEL_ID;
    if (!clientId) throw new Error("LINE_LOGIN_CHANNEL_ID not set");
    const res = await fetch("https://api.line.me/oauth2/v2.1/verify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ id_token: idToken, client_id: clientId }),
    });
    if (!res.ok) throw new HttpError(401, "ยืนยันตัวตน LINE ไม่ผ่าน");
    const info = (await res.json()) as { sub?: string; name?: string };
    if (!info.sub) throw new HttpError(401, "ยืนยันตัวตน LINE ไม่ผ่าน");
    await setSession({ lineUserId: info.sub, displayName: info.name ?? "" });
    return { ok: true };
  });
}
