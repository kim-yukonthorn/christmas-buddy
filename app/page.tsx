"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ensureLogin, fmtTime, refreshProfile, resizeImage } from "@/lib/client";
import type { Phase } from "@/lib/types";

type SlotMission = {
  id: number; title: string; kind: string; points: number; cap: number;
  photo_required: boolean; photo_hint: string | null; done: number;
};
type PersonCard = { id: string; name: string; lineName: string | null; picture: string | null };
type Me = {
  phase: Phase;
  lineName?: string;
  linePicture?: string | null;
  joinOpen?: boolean;
  removed?: boolean;
  me: { id: string; name: string; isAdmin: boolean; score: number; picture: string | null; lineName: string | null } | null;
  needsProfile?: boolean;
  buddy?: PersonCard | null;
  gift?: { bought: boolean; boughtForOther: string | null };
  slots?: { slot: number; mission: SlotMission | null }[];
  shufflesLeft?: number;
  history?: {
    id: number; title: string; points: number; note: string; revoked: boolean;
    createdAt: string; to: string | null; photoUrl: string | null;
  }[];
  budder?: PersonCard | null;
  received?: { from: string; title: string; note: string; photoUrl: string | null; createdAt: string }[];
};

export default function Home() {
  const [data, setData] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState<{ slot: number; mission: SlotMission } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Me>("/api/me"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    ensureLogin().then(load).catch((e) => setError((e as Error).message));
  }, [load]);

  // No LINE picture stored yet: re-read the profile from LINE once, then reload.
  const needsProfile = !!data?.needsProfile;
  useEffect(() => {
    if (!needsProfile) return;
    refreshProfile().then((saved) => { if (saved) load(); }).catch(() => {});
  }, [needsProfile, load]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <div className="wrap"><div className="error">{error}</div></div>;
  if (!data) return <div className="wrap center" style={{ paddingTop: 80 }}><div className="big-emoji">🎄</div>กำลังโหลด…</div>;

  if (!data.me) return <Join data={data} onDone={load} />;

  const { me, phase } = data;
  return (
    <div className="wrap">
      {error && <div className="error" onClick={() => setError(null)}>{error}</div>}

      <div className="hero">
        <div className="row" style={{ gap: 8 }}>
          {me.picture && <img className="avatar small" src={me.picture} alt="" />}
          <small>สวัสดี {me.name}{me.lineName ? ` (${me.lineName})` : ""}</small>
        </div>
        {phase === "setup" && <h1>รอเริ่มเกม 🎄</h1>}
        {(phase === "playing" || phase === "join_closed") && (
          <Person label="buddy ของคุณคือ" person={data.buddy ?? null} />
        )}
        {(phase === "reveal" || phase === "event") && (
          <Person label="budder ของคุณคือ 🎁" person={data.budder ?? null} />
        )}
        {phase !== "setup" && (
          <div className="score"><small>คะแนนของคุณ</small><b>{me.score}</b></div>
        )}
      </div>

      {me.isAdmin && (
        <div className="row end" style={{ marginBottom: 8 }}>
          <a className="btn" href="/admin" style={{ textDecoration: "none", fontSize: 14 }}>หน้าแอดมิน</a>
        </div>
      )}

      {phase === "setup" && (
        <div className="card center">
          <p>ผูกชื่อกับบัญชี LINE เรียบร้อยแล้ว</p>
          <p className="meta">เมื่อแอดมินกดเริ่มเกม จะเห็นชื่อ buddy และภารกิจที่นี่</p>
        </div>
      )}

      {(phase === "playing" || phase === "join_closed") && data.buddy && (
        <>
          <GiftCard gift={data.gift!} buddy={data.buddy.name} busy={busy}
            onToggle={(bought) => run(() => api("/api/gift", { method: "POST", json: { bought } }))} />

          <div className="row" style={{ marginTop: 20 }}>
            <h2 style={{ margin: 0 }}>ภารกิจ</h2>
            <div className="spacer" />
            <span className="meta">สุ่มใหม่เหลือวันนี้ {data.shufflesLeft} ครั้ง</span>
          </div>
          <p className="meta" style={{ marginTop: 2 }}>ทำให้ {data.buddy.name} โดยไม่ให้รู้ตัวก็ได้ ทำเสร็จแล้วกด "ทำแล้ว"</p>

          {data.slots!.map((s) =>
            s.mission ? (
              <div className="card mission" key={s.slot}>
                <div className="pts">{s.mission.points}<span>คะแนน</span></div>
                <div className="body">
                  <h3>{s.mission.title}</h3>
                  <div className="meta">
                    <span className="tag">{s.mission.kind}</span>
                    {s.mission.photo_required && (
                      <span className="tag red">ต้องแนบรูป{s.mission.photo_hint ? ` (${s.mission.photo_hint})` : ""}</span>
                    )}
                    {s.mission.cap > 1 && <span>ทำแล้ว {s.mission.done}/{s.mission.cap}</span>}
                  </div>
                  <div className="row" style={{ marginTop: 10 }}>
                    <button className="small" disabled={busy} onClick={() => setSubmitting({ slot: s.slot, mission: s.mission! })}>
                      ทำแล้ว
                    </button>
                    <button className="small secondary" disabled={busy || !data.shufflesLeft}
                      onClick={() => run(() => api("/api/shuffle", { method: "POST", json: { slot: s.slot } }))}>
                      สุ่มใหม่
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="card center meta" key={s.slot}>ทำครบทุกภารกิจแล้ว 🎉</div>
            ),
          )}
        </>
      )}

      {(phase === "reveal" || phase === "event") && (
        <>
          <h2>สิ่งที่ budder ทำให้คุณ</h2>
          {!data.received?.length && <div className="card meta">ยังไม่มีรายการ</div>}
          {data.received?.map((r, i) => (
            <div className="card" key={i}>
              <h3>{r.title}</h3>
              <div className="meta">โดย {r.from} · {fmtTime(r.createdAt)}</div>
              <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{r.note}</p>
              {r.photoUrl && <img className="photo" src={r.photoUrl} alt="" />}
            </div>
          ))}
        </>
      )}

      {phase !== "setup" && !!data.history?.length && (
        <>
          <h2>ภารกิจที่ส่งแล้ว</h2>
          {data.history.map((h) => (
            <div className={`card ${h.revoked ? "revoked" : ""}`} key={h.id}>
              <div className="row">
                <h3 className="title" style={{ margin: 0 }}>{h.title}</h3>
                <div className="spacer" />
                {h.revoked ? <span className="tag red">แอดมินตัดคะแนน</span> : <span className="tag">+{h.points}</span>}
              </div>
              <div className="meta">{fmtTime(h.createdAt)}{h.to ? ` · ให้ ${h.to}` : ""}</div>
              <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{h.note}</p>
              {h.photoUrl && <img className="photo" src={h.photoUrl} alt="" />}
            </div>
          ))}
        </>
      )}

      {submitting && (
        <SubmitSheet
          slot={submitting.slot}
          mission={submitting.mission}
          onClose={() => setSubmitting(null)}
          onDone={async () => { setSubmitting(null); await load(); }}
        />
      )}
    </div>
  );
}

function Person({ label, person }: { label: string; person: PersonCard | null }) {
  return (
    <div className="person">
      {person?.picture
        ? <img className="avatar" src={person.picture} alt="" />
        : <div className="avatar placeholder">🎄</div>}
      <div style={{ minWidth: 0 }}>
        <small>{label}</small>
        <h1>{person?.name ?? "ยังไม่มี"}</h1>
        {person?.lineName && <small>LINE: {person.lineName}</small>}
      </div>
    </div>
  );
}

function Join({ data, onDone }: { data: Me; onDone: () => Promise<void> }) {
  const [nickname, setNickname] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const clean = nickname.replace(/\s+/g, "");
  const valid = /^[\u0E00-\u0E7F]{1,20}$/.test(clean);

  async function join() {
    setBusy(true);
    setError(null);
    try {
      await api("/api/register", { method: "POST", json: { nickname: clean } });
      await onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap">
      <div className="hero">
        <div className="person">
          {data.linePicture
            ? <img className="avatar" src={data.linePicture} alt="" />
            : <div className="avatar placeholder">🎄</div>}
          <div>
            <small>สวัสดี {data.lineName}</small>
            <h1>เข้าร่วมเกม Buddy</h1>
          </div>
        </div>
      </div>
      {data.removed ? (
        <div className="card meta">บัญชีนี้ถูกนำออกจากเกมแล้ว ติดต่อแอดมิน</div>
      ) : !data.joinOpen ? (
        <div className="card meta">ปิดรับคนเพิ่มแล้ว ติดต่อแอดมิน</div>
      ) : (
        <div className="card">
          {error && <div className="error">{error}</div>}
          <label style={{ marginTop: 0 }}>ชื่อเล่นของคุณ (ภาษาไทยเท่านั้น)</label>
          <input value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="เช่น ต้นข้าว" maxLength={20} />
          {nickname && !valid && <div className="meta" style={{ color: "var(--red)", marginTop: 4 }}>พิมพ์เป็นภาษาไทยเท่านั้น ไม่มีเว้นวรรค</div>}
          <p className="meta">ชื่อนี้จะโชว์ให้ budder ของคุณเห็น ตั้งแล้วเปลี่ยนเองไม่ได้ ถ้าพิมพ์ผิดให้บอกแอดมิน</p>
          <button disabled={!valid || busy} onClick={join}>{busy ? "กำลังเข้าเกม…" : "เข้าเกม"}</button>
        </div>
      )}
    </div>
  );
}

function GiftCard({ gift, buddy, busy, onToggle }: {
  gift: { bought: boolean; boughtForOther: string | null }; buddy: string; busy: boolean;
  onToggle: (bought: boolean) => void;
}) {
  return (
    <div className={`card gift ${gift.bought ? "done" : ""}`}>
      <div className="big-emoji" style={{ fontSize: 32 }}>🎁</div>
      <div style={{ flex: 1 }}>
        <h3>ของขวัญวันที่ 20 ธ.ค.</h3>
        <div className="meta">
          {gift.bought
            ? `ซื้อของขวัญให้ ${buddy} แล้ว`
            : gift.boughtForOther
              ? `buddy ของคุณเปลี่ยนเป็น ${buddy} แล้ว (เดิมซื้อให้ ${gift.boughtForOther})`
              : `ซื้อของขวัญให้ ${buddy} แล้วกดบอกที่นี่`}
        </div>
      </div>
      {gift.bought ? (
        <button className="ghost small" disabled={busy} onClick={() => onToggle(false)}>ยกเลิก</button>
      ) : (
        <button className="small" disabled={busy} onClick={() => onToggle(true)}>ซื้อแล้ว</button>
      )}
    </div>
  );
}

function SubmitSheet({ slot, mission, onClose, onDone }: {
  slot: number; mission: SlotMission; onClose: () => void; onDone: () => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canSend = note.trim().length > 0 && (!mission.photo_required || !!file) && !busy;

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("slot", String(slot));
      form.set("missionId", String(mission.id));
      form.set("note", note.trim());
      if (file) form.set("photo", await resizeImage(file), "photo.jpg");
      await api("/api/submit", { method: "POST", body: form });
      await onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <h3 style={{ margin: 0 }}>{mission.title}</h3>
          <div className="spacer" />
          <span className="tag red">+{mission.points}</span>
        </div>
        {error && <div className="error" style={{ marginTop: 10 }}>{error}</div>}
        <label>เล่าสั้นๆ ว่าทำอะไร ทำยังไง (จะโชว์ตอนเฉลย)</label>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        <label>
          รูป {mission.photo_required ? `(ต้องแนบ${mission.photo_hint ? ` ${mission.photo_hint}` : ""})` : "(ไม่บังคับ)"}
        </label>
        <input type="file" accept="image/*" onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          setFile(f);
          setPreview(f ? URL.createObjectURL(f) : null);
        }} />
        {preview && <img className="photo" src={preview} alt="" />}
        <div className="row" style={{ marginTop: 16 }}>
          <button disabled={!canSend} onClick={send}>{busy ? "กำลังส่ง…" : "ส่งภารกิจ"}</button>
          <button className="ghost" onClick={onClose}>ยกเลิก</button>
        </div>
      </div>
    </div>
  );
}
