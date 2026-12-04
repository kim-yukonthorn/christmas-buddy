import { db, must } from "@/lib/supabase";
import {
  bangkokDay, ensureSlots, getPhase, handle, HttpError, isPlayingPhase,
  requirePlayer, rerollSlot, shufflesUsedToday, SHUFFLES_PER_DAY, SLOT_COUNT,
} from "@/lib/game";

export async function POST(req: Request) {
  return handle(async () => {
    const player = await requirePlayer();
    if (!isPlayingPhase(await getPhase())) throw new HttpError(409, "ตอนนี้ยังไม่เปิดภารกิจ");
    const { slot } = (await req.json()) as { slot?: number };
    if (typeof slot !== "number" || slot < 0 || slot >= SLOT_COUNT) throw new HttpError(400, "ช่องไม่ถูกต้อง");
    const used = await shufflesUsedToday(player.id);
    if (used >= SHUFFLES_PER_DAY) throw new HttpError(409, "วันนี้ใช้ shuffle ครบแล้ว");
    await ensureSlots(player.id);
    const changed = await rerollSlot(player.id, slot);
    if (!changed) throw new HttpError(409, "ไม่มีภารกิจอื่นให้สุ่มแล้ว");
    must(await db().from("shuffle_usage").upsert({ player_id: player.id, day: bangkokDay(), used: used + 1 }));
  });
}
