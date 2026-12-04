import { db, must } from "@/lib/supabase";
import { currentBuddyId, getPhase, handle, HttpError, isPlayingPhase, requirePlayer } from "@/lib/game";

// "I bought a gift for my buddy" toggle. Records for whom, so admins know who is safe to re-pair.
export async function POST(req: Request) {
  return handle(async () => {
    const player = await requirePlayer();
    if (!isPlayingPhase(await getPhase())) throw new HttpError(409, "ตอนนี้ยังกดไม่ได้");
    const { bought } = (await req.json()) as { bought?: boolean };
    const buddyId = await currentBuddyId(player.id);
    if (bought && !buddyId) throw new HttpError(409, "ยังไม่มี buddy");
    must(await db().from("players").update(
      bought
        ? { gift_bought_for: buddyId, gift_bought_at: new Date().toISOString() }
        : { gift_bought_for: null, gift_bought_at: null },
    ).eq("id", player.id));
  });
}
