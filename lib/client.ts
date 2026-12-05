"use client";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(path, {
    ...rest,
    credentials: "same-origin",
    headers: json !== undefined ? { "Content-Type": "application/json", ...(rest.headers ?? {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? "เกิดข้อผิดพลาด");
  return data as T;
}

/**
 * Makes sure we have a server session. If the cookie is missing or expired, logs in with LIFF
 * and sends the ID token to the server, which verifies it with LINE.
 */
async function loadLiff() {
  const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
  if (!liffId) throw new Error("ยังไม่ได้ตั้งค่า LIFF ID");
  const liff = (await import("@line/liff")).default;
  await liff.init({ liffId });
  return liff;
}

/** Sends the LIFF tokens to the server, which verifies them with LINE and sets our session. */
async function sendTokens(liff: Awaited<ReturnType<typeof loadLiff>>) {
  const idToken = liff.getIDToken();
  const accessToken = liff.getAccessToken();
  if (!idToken && !accessToken) throw new ApiError(401, "no token");
  await api("/api/auth/line", { method: "POST", json: { idToken, accessToken } });
}

function relogin(liff: Awaited<ReturnType<typeof loadLiff>>): Promise<never> {
  sessionStorage.setItem("relogin", "1");
  liff.logout();
  liff.login({ redirectUri: window.location.href });
  return new Promise(() => {}); // page is navigating away
}

/**
 * Makes sure we have a server session. If the cookie is missing or expired, logs in with LIFF
 * and sends the tokens to the server, which verifies them with LINE.
 */
export async function ensureLogin(): Promise<void> {
  try {
    await api("/api/session");
    refreshProfileInBackground();
    return;
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) throw e;
  }
  const liff = await loadLiff();
  if (!liff.isLoggedIn()) {
    liff.login({ redirectUri: window.location.href });
    await new Promise(() => {});
  }
  try {
    await sendTokens(liff);
  } catch (e) {
    // Tokens expired or revoked: log in again once.
    if (sessionStorage.getItem("relogin") !== "1") await relogin(liff);
    throw e;
  }
  sessionStorage.removeItem("relogin");
  sessionStorage.setItem("profileRefreshed", "1");
}

/**
 * With a valid session we skip LINE login, so the LINE name and picture would never update.
 * Re-verify once per app open in the background, without blocking the page. If LIFF's cached
 * tokens have expired inside the LINE app, re-login once (instant there) to get fresh ones.
 */
function refreshProfileInBackground() {
  if (!process.env.NEXT_PUBLIC_LIFF_ID || sessionStorage.getItem("profileRefreshed") === "1") return;
  sessionStorage.setItem("profileRefreshed", "1");
  (async () => {
    const liff = await loadLiff();
    if (!liff.isLoggedIn()) return;
    try {
      await sendTokens(liff);
    } catch {
      if (liff.isInClient() && sessionStorage.getItem("relogin") !== "1") await relogin(liff);
    }
  })().catch(() => {});
}

/** Shrinks a photo on the phone before upload (max 1280px, JPEG). */
export async function resizeImage(file: File, max = 1280): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b ?? file), "image/jpeg", 0.82),
  );
}

export function fmtTime(iso: string) {
  return new Date(iso).toLocaleString("th-TH", {
    timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
}
