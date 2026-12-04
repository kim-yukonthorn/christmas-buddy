import { db, must, PHOTO_BUCKET } from "@/lib/supabase";
import {
  currentBuddyId, ensureSlots, getPhase, handle, HttpError, isPlayingPhase, requirePlayer, rerollSlot,
} from "@/lib/game";

export const maxDuration = 30;

// multipart form: slot, missionId, note, photo (optional file, already resized on the phone)
export async function POST(req: Request) {
  return handle(async () => {
    const player = await requirePlayer();
    if (!isPlayingPhase(await getPhase())) throw new HttpError(409, "ตอนนี้ปิดรับภารกิจแล้ว");
    const form = await req.formData();
    const slot = Number(form.get("slot"));
    const missionId = Number(form.get("missionId"));
    const note = String(form.get("note") ?? "").trim();
    const photo = form.get("photo");
    if (!note) throw new HttpError(400, "เขียนสั้นๆ ว่าทำอะไร ทำยังไง");
    if (note.length > 1000) throw new HttpError(400, "ข้อความยาวเกินไป");

    const slots = await ensureSlots(player.id);
    const s = slots.find((x) => x.slot === slot);
    if (!s?.mission || s.mission.id !== missionId) throw new HttpError(409, "ภารกิจนี้เปลี่ยนไปแล้ว ลองรีเฟรช");
    const mission = s.mission;

    let photoPath: string | null = null;
    if (photo instanceof File && photo.size > 0) {
      if (photo.size > 5 * 1024 * 1024) throw new HttpError(400, "รูปใหญ่เกินไป");
      if (!photo.type.startsWith("image/")) throw new HttpError(400, "ไฟล์ต้องเป็นรูป");
      const ext = photo.type === "image/png" ? "png" : "jpg";
      photoPath = `${player.id}/${Date.now()}-${mission.id}.${ext}`;
      const up = await db().storage.from(PHOTO_BUCKET)
        .upload(photoPath, Buffer.from(await photo.arrayBuffer()), { contentType: photo.type });
      if (up.error) throw new Error(up.error.message);
    } else if (mission.photo_required) {
      throw new HttpError(400, "ภารกิจนี้ต้องแนบรูป");
    }

    const receiverId = await currentBuddyId(player.id);
    must(await db().from("submissions").insert({
      player_id: player.id,
      receiver_id: receiverId,
      mission_id: mission.id,
      mission_title: mission.title,
      points: mission.points,
      note,
      photo_path: photoPath,
    }));
    // Refill the slot right away (free, not a shuffle). If no other mission is left, the slot keeps
    // this one while it is under its cap, and ensureSlots empties it once the cap is reached.
    await rerollSlot(player.id, slot);
    return { ok: true, points: mission.points };
  });
}
