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
    const [{ player, displayName, pictureUrl }, phase] = await Promise.all([currentPlayer(), getPhase()]);

    if (!player || !player.active) {
      return {
        phase,
        lineName: displayName,
        linePicture: pictureUrl,
        me: null,
        removed: !!player && !player.active,
        joinOpen: phase === "setup" || phase === "playing",
      };
    }

    const playing = isPlayingPhase(phase);
    const revealed = phase === "reveal" || phase === "event";
    const none = Promise.resolve(null);

    const [mine, players, links, slots, used, received] = await Promise.all([
      db().from("submissions").select("*").eq("player_id", player.id).order("created_at", { ascending: false })
        .then(must) as Promise<Submission[]>,
      phase === "setup" ? Promise.resolve([]) :
        // select("*") so this keeps working if the line_picture_url migration hasn't run yet.
        db().from("players").select("*").then(must) as Promise<Player[]>,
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
    const me = {
      id: player.id,
      name: player.name,
      isAdmin: player.is_admin,
      score,
      picture: player.line_picture_url ?? null,
      lineName: player.line_display_name,
    };
    // The client re-reads the LINE profile when we have no picture stored yet.
    const needsProfile = !player.line_picture_url;
    if (phase === "setup") return { phase, me, needsProfile };

    const nameOf = new Map(players.map((p) => [p.id, p.name]));
    const card = (id: string | null) => {
      const p = id ? players.find((x) => x.id === id) : null;
      return p ? { id: p.id, name: p.name, lineName: p.line_display_name, picture: p.line_picture_url ?? null } : null;
    };
    const buddyId = links.find((l) => l.giver_id === player.id)?.receiver_id ?? null;
    const budderId = links.find((l) => l.receiver_id === player.id)?.giver_id ?? null;
    const urls = await signedPhotoUrls([...mine, ...(received ?? [])].map((s) => s.photo_path));
    const photo = (p: string | null) => (p ? urls.get(p) ?? null : null);

    return {
      phase,
      me,
      needsProfile,
      buddy: card(buddyId),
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
      budder: revealed ? card(budderId) : null,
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
