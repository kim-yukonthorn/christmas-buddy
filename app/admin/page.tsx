"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ensureLogin, fmtTime } from "@/lib/client";
import { PHASES, type Phase } from "@/lib/types";

type AdminPlayer = {
  id: string; name: string; isAdmin: boolean; active: boolean; bound: boolean; lineName: string | null;
  picture: string | null;
  score: number; giftForCurrent: boolean; giftForOld: boolean;
};
type AdminMission = {
  id: number; title: string; kind: string; points: number; cap: number; photo_required: boolean;
  photo_hint: string | null; active: boolean; sort: number; doneCount: number;
};
type AdminSub = {
  id: number; from: string; to: string | null; title: string; points: number; note: string;
  revoked: boolean; createdAt: string; photoUrl: string | null;
};
type State = {
  phase: Phase; revealStep: number; myId: string; ringReady: boolean; ring: string[] | null;
  players: AdminPlayer[]; missions: AdminMission[]; submissions: AdminSub[];
};

const TABS = ["ภาพรวม", "ผู้เล่น", "ภารกิจที่ส่ง", "คลังภารกิจ", "คะแนน", "ประกาศผล"] as const;
type Tab = (typeof TABS)[number];

export default function Admin() {
  const [state, setState] = useState<State | null>(null);
  const [tab, setTab] = useState<Tab>("ภาพรวม");
  const [showPairs, setShowPairs] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (pairs = showPairs) => {
    try {
      setState(await api<State>(`/api/admin/state${pairs ? "?pairs=1" : ""}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [showPairs]);

  useEffect(() => { ensureLogin().then(() => load()).catch((e) => setError((e as Error).message)); }, [load]);

  async function act(body: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    try {
      await api("/api/admin/action", { method: "POST", json: body });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function togglePairs() {
    const next = !showPairs;
    setShowPairs(next);
    load(next);
  }

  if (!state) return <div className="wrap">{error ? <div className="error">{error}</div> : "กำลังโหลด…"}</div>;

  return (
    <div className="wrap wide">
      <div className="row" style={{ marginBottom: 12 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>แอดมิน 🎄</h1>
        <div className="spacer" />
        <button className={showPairs ? "danger small" : "secondary small"} onClick={togglePairs}>
          {showPairs ? "ซ่อนคู่ buddy" : "เปิดดูคู่ buddy"}
        </button>
        <a href="/" className="btn small" style={{ textDecoration: "none", padding: "6px 10px", fontSize: 14 }}>หน้าผู้เล่น</a>
      </div>
      {error && <div className="error" onClick={() => setError(null)}>{error}</div>}

      <div className="tabs">
        {TABS.map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}
      </div>

      {tab === "ภาพรวม" && <Overview state={state} busy={busy} act={act} />}
      {tab === "ผู้เล่น" && <Players state={state} busy={busy} act={act} />}
      {tab === "ภารกิจที่ส่ง" && <Feed state={state} busy={busy} act={act} />}
      {tab === "คลังภารกิจ" && <Missions state={state} busy={busy} act={act} />}
      {tab === "คะแนน" && <Leaderboard state={state} />}
      {tab === "ประกาศผล" && <Reveal state={state} busy={busy} act={act} />}
    </div>
  );
}

type Act = (body: Record<string, unknown>, confirmText?: string) => Promise<void>;

function Overview({ state, busy, act }: { state: State; busy: boolean; act: Act }) {
  const active = state.players.filter((p) => p.active);
  const bound = active.filter((p) => p.bound).length;
  const giftsLeft = active.filter((p) => !p.giftForCurrent).length;
  const current = PHASES.findIndex((p) => p.id === state.phase);
  return (
    <>
      <div className="card">
        <h3>ช่วงเกม</h3>
        <div className="phase-steps" style={{ marginTop: 8 }}>
          {PHASES.map((p, i) => (
            <button key={p.id} disabled={busy || p.id === state.phase} className={p.id === state.phase ? "on" : ""}
              onClick={() => act({ action: "setPhase", phase: p.id },
                `${i > current ? "เลื่อน" : "ย้อน"}ไปช่วง "${p.label}" ใช่ไหม?`)}>
              {i + 1}. {p.label}
            </button>
          ))}
        </div>
        <p className="meta" style={{ marginBottom: 0 }}>
          ผูก LINE แล้ว {bound}/{active.length} คน · ยังไม่ซื้อของขวัญ {giftsLeft} คน · ส่งภารกิจแล้ว {state.submissions.length} ครั้ง
        </p>
      </div>

      {state.phase === "setup" && (
        <div className="card">
          <h3>สุ่มวง</h3>
          <p className="meta">ไม่ต้องกดก็ได้ ตอนกดเริ่มเกมระบบสุ่มวงจากทุกคนที่เข้าแล้วให้เอง ปุ่มนี้ไว้ดูตัวอย่างก่อน (กด "เปิดดูคู่ buddy" ด้านบน) ถ้ามีคนเข้าเพิ่มหลังสุ่ม ตัวอย่างจะถูกล้าง</p>
          <button disabled={busy} onClick={() => act({ action: "shuffleRing" })}>
            {state.ringReady ? "สุ่มวงใหม่" : "สุ่มวง"}
          </button>
          {state.ringReady && <span className="meta" style={{ marginLeft: 8 }}>มีวงแล้ว ✓</span>}
        </div>
      )}

      {state.ring && (
        <div className="card">
          <h3>วงรถไฟ</h3>
          <p style={{ margin: 0 }}>{state.ring.join(" → ")}</p>
        </div>
      )}

      <div className="card">
        <h3>ล้างข้อมูลทดสอบ</h3>
        <p className="meta">ลบภารกิจที่ส่ง shuffle วง และสถานะของขวัญ แล้วกลับไปช่วงเตรียมเกม รายชื่อและการผูก LINE ยังอยู่</p>
        <button className="danger small" disabled={busy} onClick={() => {
          const typed = window.prompt('พิมพ์ RESET เพื่อยืนยันการล้างข้อมูล');
          if (typed) act({ action: "resetTestData", confirm: typed });
        }}>ล้างข้อมูลทดสอบ</button>
      </div>
    </>
  );
}

function Players({ state, busy, act }: { state: State; busy: boolean; act: Act }) {
  return (
    <>
      <p className="meta">ผู้เล่นตั้งชื่อเล่นเองตอนเปิดแอปครั้งแรก ถ้าเกมเริ่มแล้ว ระบบแทรกเข้าวงให้อัตโนมัติ (เลือกคนที่ยังไม่ซื้อของขวัญก่อน แล้วคนที่คะแนนน้อยสุด)</p>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr><th>ชื่อ</th><th>LINE</th><th>ของขวัญ</th><th>แอดมิน</th><th></th></tr>
          </thead>
          <tbody>
            {state.players.map((p) => (
              <tr key={p.id} className={p.active ? "" : "revoked"}>
                <td style={{ whiteSpace: "nowrap" }}>
                  {p.picture && <img className="avatar small" src={p.picture} alt="" />}{p.name}
                </td>
                <td>{p.bound ? <span className="meta">{p.lineName || "ผูกแล้ว"}</span> : <span className="tag gray">ยังไม่ผูก</span>}</td>
                <td>
                  {p.giftForCurrent ? <span className="tag">ซื้อแล้ว</span>
                    : p.giftForOld ? <span className="tag red">ซื้อให้คนเดิม</span>
                    : <span className="tag gray">ยังไม่ซื้อ</span>}
                </td>
                <td>
                  <input type="checkbox" style={{ width: "auto" }} checked={p.isAdmin}
                    disabled={busy || p.id === state.myId}
                    onChange={(e) => act({ action: "setAdmin", id: p.id, isAdmin: e.target.checked })} />
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="ghost small" disabled={busy} onClick={() => {
                    const name = window.prompt("แก้ชื่อ", p.name);
                    if (name && name !== p.name) act({ action: "renamePlayer", id: p.id, name });
                  }}>แก้ชื่อ</button>
                  {state.phase === "setup" && (
                    <button className="ghost small" disabled={busy}
                      onClick={() => act({ action: "deletePlayer", id: p.id }, `ลบ ${p.name} ออกจากรายชื่อ?`)}>ลบ</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Feed({ state, busy, act }: { state: State; busy: boolean; act: Act }) {
  if (!state.submissions.length) return <div className="card meta">ยังไม่มีใครส่งภารกิจ</div>;
  return (
    <>
      {state.submissions.map((s) => (
        <div className={`card ${s.revoked ? "revoked" : ""}`} key={s.id}>
          <div className="row">
            <h3 className="title" style={{ margin: 0 }}>{s.title}</h3>
            <span className="tag">+{s.points}</span>
            <div className="spacer" />
            <button className={s.revoked ? "secondary small" : "danger small"} disabled={busy}
              onClick={() => act({ action: "revoke", id: s.id, revoked: !s.revoked },
                s.revoked ? "คืนคะแนนรายการนี้?" : `ตัดคะแนนรายการนี้ของ ${s.from}? ผู้เล่นจะเห็นว่าโดนตัด`)}>
              {s.revoked ? "คืนคะแนน" : "ตัดคะแนน"}
            </button>
          </div>
          <div className="meta">โดย {s.from}{s.to ? ` → ${s.to}` : ""} · {fmtTime(s.createdAt)}</div>
          <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{s.note}</p>
          {s.photoUrl && <a href={s.photoUrl} target="_blank" rel="noreferrer"><img className="photo" src={s.photoUrl} alt="" /></a>}
        </div>
      ))}
    </>
  );
}

const EMPTY_MISSION = { title: "", kind: "ต่อหน้า", points: 5, cap: 1, photo_required: false, photo_hint: "" };

function Missions({ state, busy, act }: { state: State; busy: boolean; act: Act }) {
  const [editing, setEditing] = useState<(typeof EMPTY_MISSION & { id?: number }) | null>(null);
  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="meta">แก้คะแนนมีผลกับการส่งครั้งต่อไปเท่านั้น ปิดภารกิจแล้วช่องของผู้เล่นจะสุ่มใหม่ให้เองโดยไม่เสีย shuffle</span>
        <div className="spacer" />
        <button className="small" onClick={() => setEditing({ ...EMPTY_MISSION })}>+ เพิ่มภารกิจ</button>
      </div>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr><th>ภารกิจ</th><th className="num">คะแนน</th><th className="num">เพดาน</th><th>รูป</th><th className="num">ทำแล้ว</th><th></th></tr>
          </thead>
          <tbody>
            {state.missions.map((m) => (
              <tr key={m.id} className={m.active ? "" : "revoked"}>
                <td><div className="title">{m.title}</div><span className="meta">{m.kind}</span></td>
                <td className="num">{m.points}</td>
                <td className="num">{m.cap}</td>
                <td>{m.photo_required ? `ต้อง${m.photo_hint ? ` (${m.photo_hint})` : ""}` : ""}</td>
                <td className="num">{m.doneCount}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="ghost small" onClick={() => setEditing({
                    id: m.id, title: m.title, kind: m.kind, points: m.points, cap: m.cap,
                    photo_required: m.photo_required, photo_hint: m.photo_hint ?? "",
                  })}>แก้</button>
                  <button className="ghost small" disabled={busy}
                    onClick={() => act({ action: "missionActive", id: m.id, active: !m.active })}>
                    {m.active ? "ปิด" : "เปิด"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="sheet-bg" onClick={() => setEditing(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>{editing.id ? "แก้ภารกิจ" : "เพิ่มภารกิจ"}</h3>
            <label>ชื่อภารกิจ</label>
            <input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            <label>แบบ</label>
            <select value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value })}>
              <option>ต่อหน้า</option><option>ลับหลัง</option><option>ต่อหน้า/ลับหลัง</option>
            </select>
            <div className="row">
              <div style={{ flex: 1 }}>
                <label>คะแนน</label>
                <input type="number" min={0} value={editing.points}
                  onChange={(e) => setEditing({ ...editing, points: Number(e.target.value) })} />
              </div>
              <div style={{ flex: 1 }}>
                <label>เพดาน (ครั้ง)</label>
                <input type="number" min={1} value={editing.cap}
                  onChange={(e) => setEditing({ ...editing, cap: Number(e.target.value) })} />
              </div>
            </div>
            <label>
              <input type="checkbox" style={{ width: "auto", marginRight: 6 }} checked={editing.photo_required}
                onChange={(e) => setEditing({ ...editing, photo_required: e.target.checked })} />
              ต้องแนบรูป
            </label>
            {editing.photo_required && (
              <>
                <label>คำแนะนำรูป (ไม่บังคับ เช่น แคปหน้าจอ)</label>
                <input value={editing.photo_hint} onChange={(e) => setEditing({ ...editing, photo_hint: e.target.value })} />
              </>
            )}
            <div className="row" style={{ marginTop: 16 }}>
              <button disabled={busy || !editing.title.trim()} onClick={async () => {
                const { id, ...fields } = editing;
                await act(id ? { action: "missionUpdate", id, ...fields } : { action: "missionCreate", ...fields });
                setEditing(null);
              }}>บันทึก</button>
              <button className="ghost" onClick={() => setEditing(null)}>ยกเลิก</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Leaderboard({ state }: { state: State }) {
  const rows = state.players.filter((p) => p.active).sort((a, b) => b.score - a.score);
  return (
    <div className="card table-wrap">
      <table>
        <thead><tr><th>#</th><th>ชื่อ</th><th className="num">คะแนน</th></tr></thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={p.id}><td>{i + 1}</td><td>{p.name}</td><td className="num">{p.score}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const REVEAL_LAST = 6;
function revealLabel(step: number) {
  if (step <= 0) return "ยังไม่เริ่ม (จอแสดงหน้าเปิด)";
  if (step <= 5) return `แสดงอันดับ ${6 - step} อยู่`;
  return "แสดงทุกอันดับแล้ว";
}
function nextLabel(step: number) {
  if (step <= 0) return "เริ่ม: ประกาศอันดับ 5";
  if (step < 5) return `ถัดไป: อันดับ ${5 - step}`;
  if (step === 5) return "ถัดไป: แสดงอันดับที่เหลือ";
  return "จบแล้ว";
}

/** Remote for the big screen at /screen. The screen itself needs no login. */
function Reveal({ state, busy, act }: { state: State; busy: boolean; act: Act }) {
  const step = state.revealStep ?? 0;
  const screenUrl = typeof window !== "undefined" ? `${window.location.origin}/screen` : "/screen";
  return (
    <div className="card">
      <h3>ประกาศผลบนจอใหญ่</h3>
      <p className="meta">
        เปิด <a href="/screen" target="_blank" rel="noreferrer">{screenUrl}</a> บนเครื่องที่ต่อจอ (ไม่ต้องล็อคอิน)
        จอจะแสดงผลและกดเลื่อนที่จอเองได้ (คลิก, Space, ลูกศร) เฉพาะช่วง &quot;เฉลย&quot; และ &quot;กิจกรรมในงาน&quot;
        ปุ่มด้านล่างใช้คุมจากเครื่องนี้ได้เหมือนกัน ลิงก์นี้เห็นเฉพาะอันดับที่ประกาศไปแล้ว
      </p>
      {state.phase !== "reveal" && state.phase !== "event" && (
        <p className="meta" style={{ color: "var(--red)" }}>ตอนนี้ยังไม่ถึงช่วงเฉลย จอใหญ่จะยังแสดงแค่หน้าเปิด</p>
      )}
      <p style={{ fontSize: 18, fontWeight: 600, margin: "12px 0" }}>ตอนนี้: {revealLabel(step)}</p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button className="secondary" disabled={busy || step <= 0} onClick={() => act({ action: "setRevealStep", step: step - 1 })}>ย้อน</button>
        <button disabled={busy || step >= REVEAL_LAST} onClick={() => act({ action: "setRevealStep", step: step + 1 })}
          style={{ fontSize: 18, padding: "12px 24px" }}>{nextLabel(step)}</button>
        <div className="spacer" />
        <button className="secondary small" disabled={busy || step === 0}
          onClick={() => act({ action: "setRevealStep", step: 0 }, "กลับไปหน้าเปิด (ซ่อนผลทั้งหมด) ใช่ไหม?")}>เริ่มใหม่</button>
      </div>
    </div>
  );
}
