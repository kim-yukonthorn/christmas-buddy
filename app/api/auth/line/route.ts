import { setSession } from "@/lib/session";
import { db } from "@/lib/supabase";
import { handle, HttpError } from "@/lib/game";

type Profile = { lineUserId: string; displayName: string; pictureUrl: string | null };

// ID token: LINE checks the signature, expiry and that it was issued to our channel.
async function fromIdToken(idToken: string, clientId: string): Promise<Profile | string> {
  const res = await fetch("https://api.line.me/oauth2/v2.1/verify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ id_token: idToken, client_id: clientId }),
  });
  const info = (await res.json().catch(() => ({}))) as {
    sub?: string; name?: string; picture?: string; error_description?: string;
  };
  if (!res.ok || !info.sub) return `id token: ${info.error_description ?? res.status}`;
  return { lineUserId: info.sub, displayName: info.name ?? "", pictureUrl: info.picture ?? null };
}

// Access token: first confirm it belongs to our channel, then read the profile with it.
// LIFF keeps this token fresher than the ID token, and the profile always carries pictureUrl.
async function fromAccessToken(accessToken: string, clientId: string): Promise<Profile | string> {
  const v = await fetch(`https://api.line.me/oauth2/v2.1/verify?access_token=${encodeURIComponent(accessToken)}`);
  const vi = (await v.json().catch(() => ({}))) as { client_id?: string; expires_in?: number; error_description?: string };
  if (!v.ok || vi.client_id !== clientId || !(Number(vi.expires_in) > 0)) {
    return `access token: ${vi.error_description ?? (vi.client_id && vi.client_id !== clientId ? "wrong channel" : v.status)}`;
  }
  const p = await fetch("https://api.line.me/v2/profile", { headers: { Authorization: `Bearer ${accessToken}` } });
  const pi = (await p.json().catch(() => ({}))) as { userId?: string; displayName?: string; pictureUrl?: string };
  if (!p.ok || !pi.userId) return `profile: ${p.status}`;
  return { lineUserId: pi.userId, displayName: pi.displayName ?? "", pictureUrl: pi.pictureUrl ?? null };
}

// Sets our own session cookie from a LINE token verified server-side.
// We never trust a userId sent from the browser.
export async function POST(req: Request) {
  return handle(async () => {
    const { idToken, accessToken } = (await req.json()) as { idToken?: string; accessToken?: string };
    if (!idToken && !accessToken) throw new HttpError(400, "ไม่มี token");
    const clientId = process.env.LINE_LOGIN_CHANNEL_ID;
    if (!clientId) throw new Error("LINE_LOGIN_CHANNEL_ID not set");

    const errors: string[] = [];
    let profile: Profile | null = null;
    // Prefer the access token: it also gives the picture even when the ID token lacks it.
    if (accessToken) {
      const r = await fromAccessToken(accessToken, clientId);
      if (typeof r === "string") errors.push(r); else profile = r;
    }
    if (idToken && (!profile || !profile.pictureUrl)) {
      const r = await fromIdToken(idToken, clientId);
      if (typeof r === "string") errors.push(r);
      else if (!profile) profile = r;
      else if (r.lineUserId === profile.lineUserId) profile.pictureUrl ??= r.pictureUrl;
    }
    if (!profile) {
      console.error("LINE auth failed", errors);
      throw new HttpError(401, `ยืนยันตัวตน LINE ไม่ผ่าน (${errors.join("; ")})`);
    }

    await setSession(profile);
    // Keep the LINE name and picture fresh for players who already joined.
    const upd = await db().from("players")
      .update({ line_display_name: profile.displayName, line_picture_url: profile.pictureUrl })
      .eq("line_user_id", profile.lineUserId);
    if (upd.error) console.error("profile refresh failed", upd.error.message);
    return { ok: true, hasPicture: !!profile.pictureUrl };
  });
}
