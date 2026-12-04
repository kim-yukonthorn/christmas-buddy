import "server-only";
import { db, must, PHOTO_BUCKET } from "./supabase";
import { getSession } from "./session";
import type { Mission, Phase, Player, Submission } from "./types";

export const SLOT_COUNT = 5;
export const SHUFFLES_PER_DAY = 3;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Calendar date in Asia/Bangkok, YYYY-MM-DD. Shuffles reset at Bangkok midnight. */
export function bangkokDay(d = new Date()): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
}

export async function getPhase(): Promise<Phase> {
  const row = must(await db().from("game_state").select("phase").eq("id", 1).single()) as { phase: Phase };
  return row.phase;
}

export function isPlayingPhase(p: Phase) {
  return p === "playing" || p === "join_closed";
}

export async function currentPlayer(): Promise<{ lineUserId: string; displayName: string; player: Player | null }> {
  const s = await getSession();
  if (!s) throw new HttpError(401, "ยังไม่ได้เข้าสู่ระบบ");
  const player = must(
    await db().from("players").select("*").eq("line_user_id", s.lineUserId).maybeSingle(),
  ) as Player | null;
  return { ...s, player };
}

export async function requirePlayer(): Promise<Player> {
  const { player } = await currentPlayer();
  if (!player || !player.active) throw new HttpError(403, "ยังไม่ได้เลือกชื่อ");
  return player;
}

export async function requireAdmin(): Promise<Player> {
  const p = await requirePlayer();
  if (!p.is_admin) throw new HttpError(403, "เฉพาะแอดมิน");
  return p;
}

/** Current receiver for a giver, or null. */
export async function currentBuddyId(giverId: string): Promise<string | null> {
  const row = must(
    await db().from("ring_links").select("receiver_id").eq("giver_id", giverId).is("ended_at", null).maybeSingle(),
  ) as { receiver_id: string } | null;
  return row?.receiver_id ?? null;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Missions this player can still be dealt: active, under their cap. */
async function availableMissions(playerId: string): Promise<Mission[]> {
  const missions = must(await db().from("missions").select("*").eq("active", true)) as Mission[];
  const subs = must(
    await db().from("submissions").select("mission_id").eq("player_id", playerId).eq("revoked", false),
  ) as { mission_id: number }[];
  const used = new Map<number, number>();
  for (const s of subs) used.set(s.mission_id, (used.get(s.mission_id) ?? 0) + 1);
  return missions.filter((m) => (used.get(m.id) ?? 0) < m.cap);
}

export type SlotView = { slot: number; mission: (Mission & { done: number }) | null };

/**
 * Loads the player's 5 slots, fixing any that are empty, hold a disabled mission,
 * or hold a mission the player has maxed out. Repairs never cost a shuffle.
 */
export async function ensureSlots(playerId: string): Promise<SlotView[]> {
  const avail = await availableMissions(playerId);
  const availById = new Map(avail.map((m) => [m.id, m]));
  const rows = must(
    await db().from("player_slots").select("slot, mission_id").eq("player_id", playerId),
  ) as { slot: number; mission_id: number | null }[];
  const bySlot = new Map(rows.map((r) => [r.slot, r.mission_id]));

  const keep = new Map<number, number>();
  for (let s = 0; s < SLOT_COUNT; s++) {
    const mid = bySlot.get(s);
    if (mid != null && availById.has(mid) && ![...keep.values()].includes(mid)) keep.set(s, mid);
  }
  const pool = shuffle(avail.filter((m) => ![...keep.values()].includes(m.id)));
  const changes: { player_id: string; slot: number; mission_id: number | null }[] = [];
  for (let s = 0; s < SLOT_COUNT; s++) {
    if (keep.has(s)) continue;
    const next = pool.shift();
    const mid = next?.id ?? null;
    if (next) keep.set(s, next.id);
    if (!bySlot.has(s) || bySlot.get(s) !== mid) changes.push({ player_id: playerId, slot: s, mission_id: mid });
  }
  if (changes.length) must(await db().from("player_slots").upsert(changes));

  const doneCounts = await doneByMission(playerId);
  const out: SlotView[] = [];
  for (let s = 0; s < SLOT_COUNT; s++) {
    const mid = keep.get(s);
    const m = mid != null ? availById.get(mid)! : null;
    out.push({ slot: s, mission: m ? { ...m, done: doneCounts.get(m.id) ?? 0 } : null });
  }
  return out;
}

async function doneByMission(playerId: string) {
  const subs = must(
    await db().from("submissions").select("mission_id").eq("player_id", playerId).eq("revoked", false),
  ) as { mission_id: number }[];
  const m = new Map<number, number>();
  for (const s of subs) m.set(s.mission_id, (m.get(s.mission_id) ?? 0) + 1);
  return m;
}

/** Replace one slot with a random mission not already showing. Returns false if nothing else is available. */
export async function rerollSlot(playerId: string, slot: number): Promise<boolean> {
  const slots = await ensureSlots(playerId);
  const showing = new Set(slots.map((s) => s.mission?.id).filter((x): x is number => x != null));
  const avail = (await availableMissions(playerId)).filter((m) => !showing.has(m.id));
  const next = avail.length ? avail[Math.floor(Math.random() * avail.length)] : null;
  if (!next) return false;
  must(await db().from("player_slots").upsert({ player_id: playerId, slot, mission_id: next.id }));
  return true;
}

export async function shufflesUsedToday(playerId: string): Promise<number> {
  const row = must(
    await db().from("shuffle_usage").select("used").eq("player_id", playerId).eq("day", bangkokDay()).maybeSingle(),
  ) as { used: number } | null;
  return row?.used ?? 0;
}

export async function scoreOf(playerId: string): Promise<number> {
  const subs = must(
    await db().from("submissions").select("points").eq("player_id", playerId).eq("revoked", false),
  ) as { points: number }[];
  return subs.reduce((a, s) => a + s.points, 0);
}

export async function signedPhotoUrls(paths: (string | null)[]): Promise<Map<string, string>> {
  const list = [...new Set(paths.filter((p): p is string => !!p))];
  const out = new Map<string, string>();
  if (!list.length) return out;
  const res = await db().storage.from(PHOTO_BUCKET).createSignedUrls(list, 60 * 60);
  if (res.error) throw new Error(res.error.message);
  for (const r of res.data) if (r.path && r.signedUrl) out.set(r.path, r.signedUrl);
  return out;
}

export async function allPlayers(): Promise<Player[]> {
  return must(await db().from("players").select("*").order("name")) as Player[];
}

export async function allSubmissions(): Promise<Submission[]> {
  return must(await db().from("submissions").select("*").order("created_at", { ascending: false })) as Submission[];
}

/** Wraps a route handler body: maps HttpError to its status, anything else to 500. */
export async function handle(fn: () => Promise<unknown>): Promise<Response> {
  try {
    const body = await fn();
    return Response.json(body ?? { ok: true });
  } catch (e) {
    if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
    console.error(e);
    return Response.json({ error: "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง" }, { status: 500 });
  }
}
