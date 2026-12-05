import { setSession } from "@/lib/session";
import { db } from "@/lib/supabase";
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
    const info = (await res.json()) as { sub?: string; name?: string; picture?: string };
    if (!info.sub) throw new HttpError(401, "ยืนยันตัวตน LINE ไม่ผ่าน");
    const profile = { lineUserId: info.sub, displayName: info.name ?? "", pictureUrl: info.picture ?? null };
    await setSession(profile);
    // Keep the LINE name and picture fresh for players who already joined. Best effort.
    const upd = await db().from("players")
      .update({ line_display_name: profile.displayName, line_picture_url: profile.pictureUrl })
      .eq("line_user_id", info.sub);
    if (upd.error) console.error("profile refresh failed", upd.error.message);
    return { ok: true };
  });
}
