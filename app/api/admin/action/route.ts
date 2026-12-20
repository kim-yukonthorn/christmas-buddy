import { db, must } from "@/lib/supabase";
import { generateRing, getPhase, handle, HttpError, requireAdmin, REVEAL_LAST_STEP, ringIsValid } from "@/lib/game";
import { PHASES, type Phase } from "@/lib/types";

type Body = Record<string, unknown> & { action: string };

function str(v: unknown, field: string): string {
  if (typeof v !== "string" || !v.trim()) throw new HttpError(400, `ต้องใส่ ${field}`);
  return v.trim();
}

const MISSION_FIELDS = ["title", "kind", "points", "cap", "photo_required", "photo_hint", "sort"] as const;

function missionPatch(b: Body) {
  const patch: Record<string, unknown> = {};
  for (const f of MISSION_FIELDS) if (b[f] !== undefined) patch[f] = b[f];
  if ("title" in patch) patch.title = str(patch.title, "ชื่อภารกิจ");
  for (const f of ["points", "cap", "sort"]) {
    if (f in patch) {
      const n = Number(patch[f]);
      if (!Number.isInteger(n) || n < 0) throw new HttpError(400, `${f} ต้องเป็นจำนวนเต็ม`);
      patch[f] = n;
    }
  }
  if ("cap" in patch && (patch.cap as number) < 1) throw new HttpError(400, "เพดานต้องอย่างน้อย 1");
  if ("photo_required" in patch) patch.photo_required = !!patch.photo_required;
  if ("photo_hint" in patch) patch.photo_hint = patch.photo_hint ? String(patch.photo_hint) : null;
  return patch;
}

export async function POST(req: Request) {
  return handle(async () => {
    await requireAdmin();
    const b = (await req.json()) as Body;
    const phase = await getPhase();

    switch (b.action) {
      case "addPlayers": {
        if (phase !== "setup") throw new HttpError(409, "หลังเริ่มเกมแล้วใช้ปุ่มเพิ่มคนเข้าช้า");
        const names = (Array.isArray(b.names) ? b.names : String(b.names ?? "").split("\n"))
          .map((n) => String(n).trim()).filter(Boolean);
        if (!names.length) throw new HttpError(400, "ใส่ชื่ออย่างน้อย 1 ชื่อ");
        must(await db().from("players").upsert(names.map((name) => ({ name })), { onConflict: "name", ignoreDuplicates: true }));
        // Roster changed: any drafted ring is stale.
        must(await db().from("ring_links").delete().is("ended_at", null));
        return { ok: true };
      }
      case "renamePlayer": {
        must(await db().from("players").update({ name: str(b.name, "ชื่อ") }).eq("id", str(b.id, "id")));
        return { ok: true };
      }
      case "unbind": {
        must(await db().from("players")
          .update({ line_user_id: null, line_display_name: null, bound_at: null }).eq("id", str(b.id, "id")));
        return { ok: true };
      }
      case "setAdmin": {
        must(await db().from("players").update({ is_admin: !!b.isAdmin }).eq("id", str(b.id, "id")));
        return { ok: true };
      }
      case "deletePlayer": {
        if (phase !== "setup") throw new HttpError(409, "หลังเริ่มเกมแล้วใช้ปุ่มเอาคนออก");
        const id = str(b.id, "id");
        must(await db().from("ring_links").delete().is("ended_at", null));
        must(await db().from("players").delete().eq("id", id));
        return { ok: true };
      }
      case "shuffleRing": {
        if (phase !== "setup") throw new HttpError(409, "สุ่มวงได้เฉพาะช่วงเตรียมเกม");
        await generateRing();
        return { ok: true };
      }
      case "setPhase": {
        const to = b.phase as Phase;
        if (!PHASES.some((p) => p.id === to)) throw new HttpError(400, "ช่วงเกมไม่ถูกต้อง");
        // Starting the game locks the ring. If no valid preview exists (people joined since), draw one now.
        if (to === "playing" && phase === "setup" && !(await ringIsValid())) await generateRing();
        must(await db().from("game_state").update({ phase: to, updated_at: new Date().toISOString() }).eq("id", 1));
        return { ok: true };
      }
      case "setRevealStep": {
        const step = Number(b.step);
        if (!Number.isInteger(step) || step < 0 || step > REVEAL_LAST_STEP) throw new HttpError(400, "สเตปไม่ถูกต้อง");
        must(await db().from("game_state").update({ reveal_step: step, updated_at: new Date().toISOString() }).eq("id", 1));
        return { ok: true };
      }
      case "revoke": {
        const revoked = !!b.revoked;
        must(await db().from("submissions")
          .update({ revoked, revoked_at: revoked ? new Date().toISOString() : null }).eq("id", Number(b.id)));
        return { ok: true };
      }
      case "missionCreate": {
        const patch = missionPatch(b);
        if (!patch.title || patch.points === undefined) throw new HttpError(400, "ต้องใส่ชื่อและคะแนน");
        must(await db().from("missions").insert(patch));
        return { ok: true };
      }
      case "missionUpdate": {
        // Points changes apply to future submissions only: past rows keep their own points.
        must(await db().from("missions").update(missionPatch(b)).eq("id", Number(b.id)));
        return { ok: true };
      }
      case "missionActive": {
        // Disabled missions drop out of slots on each player's next load, without costing a shuffle.
        must(await db().from("missions").update({ active: !!b.active }).eq("id", Number(b.id)));
        return { ok: true };
      }
      case "resetTestData": {
        if (b.confirm !== "RESET") throw new HttpError(400, "พิมพ์ RESET เพื่อยืนยัน");
        const all = { neq: "00000000-0000-0000-0000-000000000000" };
        must(await db().from("submissions").delete().gte("id", 0));
        must(await db().from("shuffle_usage").delete().neq("player_id", all.neq));
        must(await db().from("player_slots").delete().neq("player_id", all.neq));
        must(await db().from("event_picks").delete().neq("player_id", all.neq));
        must(await db().from("ring_links").delete().gte("id", 0));
        must(await db().from("players").update({ gift_bought_for: null, gift_bought_at: null }).neq("id", all.neq));
        if (b.unbindAll) {
          must(await db().from("players")
            .update({ line_user_id: null, line_display_name: null, bound_at: null }).eq("is_admin", false));
        }
        must(await db().from("game_state").update({ phase: "setup", reveal_step: 0, updated_at: new Date().toISOString() }).eq("id", 1));
        return { ok: true };
      }
      default:
        throw new HttpError(400, "ไม่รู้จักคำสั่งนี้");
    }
  });
}
