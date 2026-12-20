import "server-only";
import { db, must, PHOTO_BUCKET } from "./supabase";
import { getSession } from "./session";
import type { Mission, Phase, Player, Submission } from "./types";

export const SLOT_COUNT = 5;
export const SHUFFLES_PER_DAY = 15;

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

export async function currentPlayer(): Promise<{
  lineUserId: string; displayName: string; pictureUrl: string | null; player: Player | null;
}> {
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

export type SlotView = { slot: number; mission: (Mission & { done: number }) | null };

/** Active missions, this player's done counts and their slot rows, fetched in parallel. */
async function slotInputs(playerId: string) {
  const [missions, subs, rows] = await Promise.all([
    db().from("missions").select("*").eq("active", true).then(must) as Promise<Mission[]>,
    db().from("submissions").select("mission_id").eq("player_id", playerId).eq("revoked", false)
      .then(must) as Promise<{ mission_id: number }[]>,
    db().from("player_slots").select("slot, mission_id").eq("player_id", playerId)
      .then(must) as Promise<{ slot: number; mission_id: number | null }[]>,
  ]);
  const done = new Map<number, number>();
  for (const x of subs) done.set(x.mission_id, (done.get(x.mission_id) ?? 0) + 1);
  // Missions this player can still be dealt: active and under their cap.
  const avail = missions.filter((m) => (done.get(m.id) ?? 0) < m.cap);
  return { avail, done, rows };
}

/**
 * Loads the player's 5 slots, fixing any that are empty, hold a disabled mission,
 * or hold a mission the player has maxed out. Repairs never cost a shuffle.
 */
export async function ensureSlots(playerId: string): Promise<SlotView[]> {
  const { avail, done, rows } = await slotInputs(playerId);
  const availById = new Map(avail.map((m) => [m.id, m]));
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

  const out: SlotView[] = [];
  for (let s = 0; s < SLOT_COUNT; s++) {
    const mid = keep.get(s);
    const m = mid != null ? availById.get(mid)! : null;
    out.push({ slot: s, mission: m ? { ...m, done: done.get(m.id) ?? 0 } : null });
  }
  return out;
}

/** Replace one slot with a random mission not already showing. Returns false if nothing else is available. */
export async function rerollSlot(playerId: string, slot: number): Promise<boolean> {
  const slots = await ensureSlots(playerId);
  const showing = new Set(slots.map((s) => s.mission?.id).filter((x): x is number => x != null));
  const { avail } = await slotInputs(playerId);
  const options = avail.filter((m) => !showing.has(m.id));
  const next = options.length ? options[Math.floor(Math.random() * options.length)] : null;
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

/** True when the current ring is one cycle covering exactly the active players who joined via LINE. */
export async function ringIsValid(): Promise<boolean> {
  const [players, links] = await Promise.all([
    db().from("players").select("id").eq("active", true).not("line_user_id", "is", null)
      .then(must) as Promise<{ id: string }[]>,
    db().from("ring_links").select("giver_id, receiver_id").is("ended_at", null)
      .then(must) as Promise<{ giver_id: string; receiver_id: string }[]>,
  ]);
  const ids = new Set(players.map((p) => p.id));
  if (players.length < 2 || links.length !== players.length) return false;
  if (links.some((l) => !ids.has(l.giver_id) || !ids.has(l.receiver_id))) return false;
  const next = new Map(links.map((l) => [l.giver_id, l.receiver_id]));
  const seen = new Set<string>();
  let cur = links[0].giver_id;
  while (!seen.has(cur)) { seen.add(cur); cur = next.get(cur)!; }
  return seen.size === players.length;
}

/** Draws a fresh single ring over all active players (setup phase only). */
export async function generateRing(): Promise<void> {
  // Only people who actually joined through LINE. Names typed in by an admin but never claimed are left out.
  const players = must(
    await db().from("players").select("id").eq("active", true).not("line_user_id", "is", null),
  ) as { id: string }[];
  if (players.length < 2) throw new HttpError(409, "ต้องมีผู้เล่นอย่างน้อย 2 คน");
  const order = shuffle(players.map((p) => p.id));
  must(await db().from("ring_links").delete().is("ended_at", null));
  must(await db().from("ring_links").insert(
    order.map((id, i) => ({ giver_id: id, receiver_id: order[(i + 1) % order.length] })),
  ));
}

/**
 * Late join: splits one link A→B into A→new→B. A is chosen among players who have not
 * bought a gift for their current buddy (so nobody's gift is wasted), then lowest score,
 * random among ties. A keeps their points and sees the newcomer as their buddy.
 */
export async function insertIntoRing(newId: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [links, players, subs] = await Promise.all([
      db().from("ring_links").select("id, giver_id, receiver_id").is("ended_at", null)
        .then(must) as Promise<{ id: number; giver_id: string; receiver_id: string }[]>,
      db().from("players").select("id, gift_bought_for").eq("active", true)
        .then(must) as Promise<{ id: string; gift_bought_for: string | null }[]>,
      db().from("submissions").select("player_id, points").eq("revoked", false)
        .then(must) as Promise<{ player_id: string; points: number }[]>,
    ]);
    if (!links.length) return; // no ring yet (setup); the ring is drawn at game start
    const score = new Map<string, number>();
    for (const s of subs) score.set(s.player_id, (score.get(s.player_id) ?? 0) + s.points);
    const giftFor = new Map(players.map((p) => [p.id, p.gift_bought_for]));
    const candidates = shuffle(links.filter((l) => l.giver_id !== newId)).sort((a, b) => {
      const ga = giftFor.get(a.giver_id) === a.receiver_id ? 1 : 0;
      const gb = giftFor.get(b.giver_id) === b.receiver_id ? 1 : 0;
      if (ga !== gb) return ga - gb;
      return (score.get(a.giver_id) ?? 0) - (score.get(b.giver_id) ?? 0);
    });
    const pick = candidates[0];
    if (!pick) return;
    const ended = must(await db().from("ring_links").update({ ended_at: new Date().toISOString() })
      .eq("id", pick.id).is("ended_at", null).select("id")) as { id: number }[];
    if (!ended.length) continue; // someone else joined at the same moment; pick again
    must(await db().from("ring_links").insert([
      { giver_id: pick.giver_id, receiver_id: newId },
      { giver_id: newId, receiver_id: pick.receiver_id },
    ]));
    return;
  }
  throw new HttpError(409, "มีคนเข้าพร้อมกันหลายคน ลองใหม่อีกครั้ง");
}

/** Big-screen reveal: 0 = nothing shown, 1..5 = ranks 5 down to 1 revealed one by one, 6 = everyone. */
export const REVEAL_TOP = 5;
export const REVEAL_LAST_STEP = REVEAL_TOP + 1;

export async function getRevealStep(): Promise<number> {
  const row = must(await db().from("game_state").select("reveal_step").eq("id", 1).single()) as { reveal_step: number };
  return row.reveal_step ?? 0;
}

export type RankedPlayer = { rank: number; name: string; picture: string | null; score: number };

/**
 * Players who joined through LINE, by score (ties share a rank: 1, 2, 2, 4),
 * same score sorted by name so the order is stable between screens.
 */
export async function rankedPlayers(): Promise<RankedPlayer[]> {
  const [players, subs] = await Promise.all([
    db().from("players").select("id, name, line_picture_url").eq("active", true).not("line_user_id", "is", null)
      .then(must) as Promise<{ id: string; name: string; line_picture_url: string | null }[]>,
    db().from("submissions").select("player_id, points").eq("revoked", false)
      .then(must) as Promise<{ player_id: string; points: number }[]>,
  ]);
  const score = new Map<string, number>();
  for (const s of subs) score.set(s.player_id, (score.get(s.player_id) ?? 0) + s.points);
  const rows = players
    .map((p) => ({ name: p.name, picture: p.line_picture_url, score: score.get(p.id) ?? 0 }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "th"));
  return rows.map((r) => ({ ...r, rank: rows.findIndex((x) => x.score === r.score) + 1 }));
}

/** What the big screen may show at this step: only places already announced. Position = 1-based place in the order. */
export function revealedAt(step: number, ranked: RankedPlayer[]) {
  if (step <= 0) return [];
  if (step >= REVEAL_LAST_STEP) return ranked.map((r, i) => ({ ...r, pos: i + 1 }));
  const from = REVEAL_TOP + 1 - step; // step 1 -> position 5, step 5 -> position 1
  return ranked.map((r, i) => ({ ...r, pos: i + 1 })).filter((r) => r.pos >= from && r.pos <= REVEAL_TOP);
}
