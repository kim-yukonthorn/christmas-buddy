import { db, must } from "@/lib/supabase";
import { currentPlayer, getPhase, handle, HttpError, insertIntoRing } from "@/lib/game";

const THAI_NICKNAME = /^[฀-๿]{1,20}$/;

// First visit: the player types their own Thai nickname and joins right away.
// Before the game starts they just join the roster (the ring is drawn at start);
// while the game is running they are inserted into the ring; after join closes, nobody new.
export async function POST(req: Request) {
  return handle(async () => {
    const [{ player, lineUserId, displayName, pictureUrl }, phase] = await Promise.all([currentPlayer(), getPhase()]);
    if (player) throw new HttpError(409, "บัญชีนี้เข้าเกมแล้ว");
    if (phase !== "setup" && phase !== "playing") throw new HttpError(409, "ปิดรับคนเพิ่มแล้ว ติดต่อแอดมิน");
    const { nickname } = (await req.json()) as { nickname?: string };
    const name = String(nickname ?? "").replace(/\s+/g, "");
    if (!THAI_NICKNAME.test(name)) throw new HttpError(400, "ใส่ชื่อเล่นเป็นภาษาไทยเท่านั้น ไม่เกิน 20 ตัวอักษร");

    const ins = await db().from("players").insert({
      name,
      line_user_id: lineUserId,
      line_display_name: displayName,
      bound_at: new Date().toISOString(),
    }).select("id").single();
    if (ins.error) {
      if (ins.error.code === "23505") {
        throw new HttpError(409, ins.error.message.includes("line_user_id")
          ? "บัญชีนี้เข้าเกมแล้ว" : `ชื่อ "${name}" มีคนใช้แล้ว ลองชื่ออื่นหรือเติมอักษรย่อนามสกุล`);
      }
      throw new Error(ins.error.message);
    }
    const id = (ins.data as { id: string }).id;
    // Picture column was added later; don't fail the join if the migration hasn't run.
    const pic = await db().from("players").update({ line_picture_url: pictureUrl }).eq("id", id);
    if (pic.error) console.error("picture save failed", pic.error.message);

    if (phase === "setup") {
      // A ring drawn as a preview no longer covers everyone; it is redrawn at game start.
      must(await db().from("ring_links").delete().is("ended_at", null));
    } else {
      await insertIntoRing(id);
    }
    return { ok: true };
  });
}
