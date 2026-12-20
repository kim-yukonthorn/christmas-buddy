import { db, must } from "@/lib/supabase";
import { allPlayers, allSubmissions, getPhase, getRevealStep, handle, requireAdmin, signedPhotoUrls } from "@/lib/game";
import type { Mission } from "@/lib/types";

export const dynamic = "force-dynamic";

// Admins play too, so buddy pairs are only sent when the admin explicitly asks (?pairs=1).
export async function GET(req: Request) {
  return handle(async () => {
    const admin = await requireAdmin();
    const showPairs = new URL(req.url).searchParams.get("pairs") === "1";
    const [phase, revealStep, players, subs, missions, links] = await Promise.all([
      getPhase(),
      getRevealStep(),
      allPlayers(),
      allSubmissions(),
      db().from("missions").select("*").order("sort").order("id").then(must) as Promise<Mission[]>,
      db().from("ring_links").select("giver_id, receiver_id").is("ended_at", null)
        .then(must) as Promise<{ giver_id: string; receiver_id: string }[]>,
    ]);
    const nameOf = new Map(players.map((p) => [p.id, p.name]));
    const receiverOf = new Map(links.map((l) => [l.giver_id, l.receiver_id]));
    const score = new Map<string, number>();
    const doneCount = new Map<number, number>();
    for (const s of subs) {
      if (s.revoked) continue;
      score.set(s.player_id, (score.get(s.player_id) ?? 0) + s.points);
      doneCount.set(s.mission_id, (doneCount.get(s.mission_id) ?? 0) + 1);
    }
    const urls = await signedPhotoUrls(subs.slice(0, 300).map((s) => s.photo_path));

    // Ring as one ordered chain, starting from any player.
    let ring: string[] | null = null;
    if (showPairs && links.length) {
      ring = [];
      const start = links[0].giver_id;
      let cur: string | undefined = start;
      const seen = new Set<string>();
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        ring.push(nameOf.get(cur) ?? "?");
        cur = receiverOf.get(cur);
      }
      if (cur === start) ring.push(nameOf.get(start) ?? "?");
    }

    return {
      phase,
      revealStep,
      myId: admin.id,
      ringReady: links.length > 0,
      ring,
      players: players.map((p) => ({
        id: p.id,
        name: p.name,
        isAdmin: p.is_admin,
        active: p.active,
        bound: !!p.line_user_id,
        lineName: p.line_display_name,
        picture: p.line_picture_url ?? null,
        score: score.get(p.id) ?? 0,
        // Whether they have bought a gift for their CURRENT buddy. Never says who that is.
        giftForCurrent: !!p.gift_bought_for && p.gift_bought_for === receiverOf.get(p.id),
        giftForOld: !!p.gift_bought_for && p.gift_bought_for !== receiverOf.get(p.id),
      })),
      missions: missions.map((m) => ({ ...m, doneCount: doneCount.get(m.id) ?? 0 })),
      submissions: subs.slice(0, 300).map((s) => ({
        id: s.id,
        from: nameOf.get(s.player_id) ?? "?",
        to: showPairs && s.receiver_id ? nameOf.get(s.receiver_id) ?? "?" : null,
        title: s.mission_title,
        points: s.points,
        note: s.note,
        revoked: s.revoked,
        createdAt: s.created_at,
        photoUrl: s.photo_path ? urls.get(s.photo_path) ?? null : null,
      })),
    };
  });
}
