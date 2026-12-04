import { db, must } from "@/lib/supabase";
import {
  currentBuddyId, currentPlayer, ensureSlots, getPhase, handle, isPlayingPhase,
  scoreOf, shufflesUsedToday, signedPhotoUrls, SHUFFLES_PER_DAY,
} from "@/lib/game";
import type { Player, Submission } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const { player, displayName } = await currentPlayer();
    const phase = await getPhase();

    if (!player || !player.active) {
      const free = must(
        await db().from("players").select("id, name").is("line_user_id", null).eq("active", true).order("name"),
      ) as { id: string; name: string }[];
      return { phase, lineName: displayName, me: null, freeNames: free };
    }

    const me = {
      id: player.id,
      name: player.name,
      isAdmin: player.is_admin,
      score: await scoreOf(player.id),
    };
    if (phase === "setup") return { phase, me };

    const players = must(await db().from("players").select("id, name")) as Pick<Player, "id" | "name">[];
    const nameOf = new Map(players.map((p) => [p.id, p.name]));
    const buddyId = await currentBuddyId(player.id);

    const mine = must(
      await db().from("submissions").select("*").eq("player_id", player.id).order("created_at", { ascending: false }),
    ) as Submission[];

    let received: { from: string; title: string; note: string; photoUrl: string | null; createdAt: string }[] = [];
    let budder: string | null = null;
    if (phase === "reveal" || phase === "event") {
      const rec = must(
        await db().from("submissions").select("*").eq("receiver_id", player.id).eq("revoked", false)
          .order("created_at"),
      ) as Submission[];
      const urls = await signedPhotoUrls(rec.map((s) => s.photo_path));
      received = rec.map((s) => ({
        from: nameOf.get(s.player_id) ?? "?",
        title: s.mission_title,
        note: s.note,
        photoUrl: s.photo_path ? urls.get(s.photo_path) ?? null : null,
        createdAt: s.created_at,
      }));
      const b = must(
        await db().from("ring_links").select("giver_id").eq("receiver_id", player.id).is("ended_at", null).maybeSingle(),
      ) as { giver_id: string } | null;
      budder = b ? nameOf.get(b.giver_id) ?? null : null;
    }

    const urls = await signedPhotoUrls(mine.map((s) => s.photo_path));
    const history = mine.map((s) => ({
      id: s.id,
      title: s.mission_title,
      points: s.points,
      note: s.note,
      revoked: s.revoked,
      createdAt: s.created_at,
      to: s.receiver_id ? nameOf.get(s.receiver_id) ?? null : null,
      photoUrl: s.photo_path ? urls.get(s.photo_path) ?? null : null,
    }));

    const playing = isPlayingPhase(phase);
    return {
      phase,
      me,
      buddy: buddyId ? { id: buddyId, name: nameOf.get(buddyId) ?? "?" } : null,
      gift: {
        bought: !!player.gift_bought_for && player.gift_bought_for === buddyId,
        boughtForOther: !!player.gift_bought_for && player.gift_bought_for !== buddyId
          ? nameOf.get(player.gift_bought_for) ?? null : null,
      },
      slots: playing ? await ensureSlots(player.id) : [],
      shufflesLeft: playing ? Math.max(0, SHUFFLES_PER_DAY - (await shufflesUsedToday(player.id))) : 0,
      history,
      budder,
      received,
    };
  });
}
