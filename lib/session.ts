import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

const COOKIE = "buddy_session";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

export type Session = { lineUserId: string; displayName: string; pictureUrl: string | null };

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error("SESSION_SECRET not set (min 16 chars)");
  return new TextEncoder().encode(s);
}

export async function setSession(s: Session) {
  const token = await new SignJWT({ name: s.displayName, pic: s.pictureUrl })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(s.lineUserId)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (!payload.sub) return null;
    return {
      lineUserId: payload.sub,
      displayName: String(payload.name ?? ""),
      pictureUrl: typeof payload.pic === "string" ? payload.pic : null,
    };
  } catch {
    return null;
  }
}
