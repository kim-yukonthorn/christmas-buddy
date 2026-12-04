import { db, must } from "@/lib/supabase";
import { currentPlayer, handle, HttpError } from "@/lib/game";

// First visit: player picks their own name. Binding is permanent until an admin unbinds.
export async function POST(req: Request) {
  return handle(async () => {
    const { player, lineUserId, displayName } = await currentPlayer();
    if (player) throw new HttpError(409, "บัญชีนี้เลือกชื่อไปแล้ว");
    const { playerId } = (await req.json()) as { playerId?: string };
    if (!playerId) throw new HttpError(400, "เลือกชื่อก่อน");
    const rows = must(
      await db().from("players")
        .update({ line_user_id: lineUserId, line_display_name: displayName, bound_at: new Date().toISOString() })
        .eq("id", playerId).is("line_user_id", null).eq("active", true).select("id"),
    ) as { id: string }[];
    if (!rows.length) throw new HttpError(409, "ชื่อนี้มีคนเลือกไปแล้ว ลองเลือกใหม่");
  });
}
