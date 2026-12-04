import { db, must } from "@/lib/supabase";
import {
  currentPlayer, ensureSlots, getPhase, handle, isPlayingPhase,
  shufflesUsedToday, signedPhotoUrls, SHUFFLES_PER_DAY,
} from "@/lib/game";
import type { Player, Submission } from "@/lib/types";

export const dynamic = "force-dynamic";

// Everything the player screen needs in one call. Queries run in parallel because each
// round trip to Supabase costs time; keep it that way when adding fields.
export async function GET() {
  return handle(async () => {
    const [{ player, displayName }, phase] = await Promise.all([currentPlayer(), getPhase()]);

    if (!player || !player.active) {
      const free = must(
        await db().from("players").select("id, name").is("line_user_id", null).eq("active", true).order("name"),
      ) as { id: string; name: string }[];
      return { phase, lineName: displayName, me: null, freeNames: free };
    }

    const playing = isPlayingPhase(phase);
    const revealed = phase === "reveal" || phase === "event";
    const none = Promise.resolve(null);

    const [mine, players, links, slots, used, received] = await Promise.all([
      db().from("submissions").select("*").eq("player_id", player.id).order("created_at", { ascending: false })
        .then(must) as Promise<Submission[]>,
      phase === "setup" ? Promise.resolve([]) :
        db().from("players").select("id, name").then(must) as Promise<Pick<Player, "id" | "name">[]>,
      phase === "setup" ? Promise.resolve([]) :
        db().from("ring_links").select("giver_id, receiver_id").is("ended_at", null)
          .or(`giver_id.eq.${player.id},receiver_id.eq.${player.id}`)
          .then(must) as Promise<{ giver_id: string; receiver_id: string }[]>,
      playing ? ensureSlots(player.id) : none,
      playing ? shufflesUsedToday(player.id) : none,
      revealed
        ? db().from("submissions").select("*").eq("receiver_id", player.id).eq("revoked", false).order("created_at")
          .then(must) as Promise<Submission[]>
        : none,
    ]);

    const score = mine.filter((s) => !s.revoked).reduce((a, s) => a + s.points, 0);
    const me = { id: player.id, name: player.name, isAdmin: player.is_admin, score };
    if (phase === "setup") return { phase, me };

    const nameOf = new Map(players.map((p) => [p.id, p.name]));
    const buddyId = links.find((l) => l.giver_id === player.id)?.receiver_id ?? null;
    const budderId = links.find((l) => l.receiver_id === player.id)?.giver_id ?? null;
    const urls = await signedPhotoUrls([...mine, ...(received ?? [])].map((s) => s.photo_path));
    const photo = (p: string | null) => (p ? urls.get(p) ?? null : null);

    return {
      phase,
      me,
      buddy: buddyId ? { id: buddyId, name: nameOf.get(buddyId) ?? "?" } : null,
      gift: {
        bought: !!player.gift_bought_for && player.gift_bought_for === buddyId,
        boughtForOther: player.gift_bought_for && player.gift_bought_for !== buddyId
          ? nameOf.get(player.gift_bought_for) ?? null : null,
      },
      slots: slots ?? [],
      shufflesLeft: used == null ? 0 : Math.max(0, SHUFFLES_PER_DAY - used),
      history: mine.map((s) => ({
        id: s.id,
        title: s.mission_title,
        points: s.points,
        note: s.note,
        revoked: s.revoked,
        createdAt: s.created_at,
        to: s.receiver_id ? nameOf.get(s.receiver_id) ?? null : null,
        photoUrl: photo(s.photo_path),
      })),
      budder: revealed && budderId ? nameOf.get(budderId) ?? null : null,
      received: (received ?? []).map((s) => ({
        from: nameOf.get(s.player_id) ?? "?",
        title: s.mission_title,
        note: s.note,
        photoUrl: photo(s.photo_path),
        createdAt: s.created_at,
      })),
    };
  });
}
