"use client";

import { useEffect, useRef, useState } from "react";
import "./screen.css";

// Big screen for the Christmas event. No LINE login: open it on any device.
// Once the game is in the reveal phase, the screen can step itself (click, Space, arrows),
// and the admin can also step from /admin; either way every open screen follows within seconds.

type Row = { pos: number; rank: number; name: string; picture: string | null; score: number };
type ScreenState = { step: number; lastStep: number; canControl: boolean; rows: Row[] };

const TOP = 5;
const POLL_MS = 1500;

const HUES = [350, 20, 40, 140, 190, 220, 260, 300];
function hue(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return HUES[h % HUES.length];
}

function Avatar({ r }: { r: Row }) {
  const [broken, setBroken] = useState(false);
  if (r.picture && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="av" src={r.picture} alt="" onError={() => setBroken(true)} />;
  }
  const h = hue(r.name);
  return (
    <div className="av" style={{ background: `linear-gradient(135deg,hsl(${h} 55% 55%),hsl(${h + 30} 50% 38%))` }}>
      {r.name.slice(0, 1)}
    </div>
  );
}

function RowView({ r, hide, compact, delay }: { r: Row; hide?: boolean; compact?: boolean; delay?: number }) {
  if (hide) return <div className="r hide"><b>{r.pos}</b></div>;
  return (
    <div className={`r p${r.rank}`} style={delay ? { animationDelay: `${delay}ms` } : undefined}>
      <b>{r.rank}</b>
      <Avatar r={r} />
      <span>{r.name}</span>
      <i>{r.score}{compact ? "" : " คะแนน"}</i>
    </div>
  );
}

const GIFT = (
  <svg viewBox="40 20 320 370" aria-hidden>
    <ellipse cx="200" cy="372" rx="130" ry="14" fill="#000" opacity=".18" />
    <rect x="80" y="170" width="240" height="196" rx="26" fill="#c22f37" />
    <rect x="180" y="170" width="40" height="196" fill="#e8b84a" />
    <rect x="62" y="128" width="276" height="62" rx="18" fill="#d63a42" />
    <rect x="180" y="128" width="40" height="62" fill="#e8b84a" />
    <path d="M200 132C170 100 112 98 120 60C126 30 168 26 200 62C232 26 274 30 280 60C288 98 230 100 200 132Z" fill="#e8b84a" stroke="#c99a2e" strokeWidth="6" />
    <ellipse cx="135" cy="272" rx="15" ry="19" fill="#2a1a14" />
    <circle cx="140" cy="264" r="5.5" fill="#fff" />
    <ellipse cx="265" cy="272" rx="15" ry="19" fill="#2a1a14" />
    <circle cx="270" cy="264" r="5.5" fill="#fff" />
    <ellipse cx="112" cy="308" rx="20" ry="11" fill="#f29aa0" opacity=".75" />
    <ellipse cx="288" cy="308" rx="20" ry="11" fill="#f29aa0" opacity=".75" />
    <path d="M176 304q24 26 48 0" fill="#2a1a14" stroke="#2a1a14" strokeWidth="6" />
  </svg>
);

export default function Screen() {
  const [state, setState] = useState<ScreenState | null>(null);
  const [offline, setOffline] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const confettiRef = useRef<() => void>(() => {});
  const lastStep = useRef<number | null>(null);

  const refresh = useRef<() => void>(() => {});
  const [busy, setBusy] = useState(false);

  // Poll the current step.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    refresh.current = () => { clearTimeout(timer); tick(); };
    async function tick() {
      try {
        const res = await fetch("/api/screen", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as ScreenState;
        if (alive) { setState(data); setOffline(false); }
      } catch {
        if (alive) setOffline(true);
      }
      if (alive) timer = setTimeout(tick, POLL_MS);
    }
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  // Snow + confetti on one canvas.
  useEffect(() => {
    const cv = canvas.current!;
    const cx = cv.getContext("2d")!;
    let W = 0, H = 0, raf = 0;
    const size = () => { W = cv.width = innerWidth; H = cv.height = innerHeight; };
    size();
    addEventListener("resize", size);
    const flakes = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 4, v: 0.3 + Math.random() * 0.9 }));
    let bits: { x: number; y: number; vx: number; vy: number; c: string; s: number; a: number }[] = [];
    const colors = ["#e8b84a", "#c22f37", "#fff", "#f29aa0"];
    confettiRef.current = () => {
      for (let i = 0; i < 200; i++) bits.push({
        x: W / 2 + (Math.random() - 0.5) * W * 0.7, y: -20 - Math.random() * H * 0.5,
        vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4, c: colors[i % 4], s: 6 + Math.random() * 6, a: Math.random() * 6,
      });
    };
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = () => {
      cx.clearRect(0, 0, W, H);
      cx.fillStyle = "rgba(255,255,255,.4)";
      for (const f of flakes) {
        f.y += f.v; f.x += Math.sin(f.y / 50) * 0.3;
        if (f.y > H) { f.y = -5; f.x = Math.random() * W; }
        cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, 7); cx.fill();
      }
      bits = bits.filter((b) => b.y < H + 20);
      for (const b of bits) {
        b.x += b.vx; b.y += b.vy; b.a += 0.1;
        cx.fillStyle = b.c; cx.save(); cx.translate(b.x, b.y); cx.rotate(b.a);
        cx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); cx.restore();
      }
      if (!still) raf = requestAnimationFrame(draw);
    };
    draw();
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", size); };
  }, []);

  // Confetti when first place appears (only on the change, not on every poll).
  useEffect(() => {
    if (!state) return;
    if (lastStep.current !== null && state.step === TOP && lastStep.current < TOP) confettiRef.current();
    lastStep.current = state.step;
  }, [state]);

  async function go(delta: number) {
    if (!state?.canControl || busy) return;
    const to = Math.max(0, Math.min(state.lastStep, state.step + delta));
    if (to === state.step) return;
    setBusy(true);
    try {
      await fetch("/api/screen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step: to }) });
    } finally {
      setBusy(false);
      refresh.current();
    }
  }
  const goRef = useRef(go);
  goRef.current = go;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "ArrowRight" || e.key === "PageDown" || e.key === "Enter") { e.preventDefault(); goRef.current(1); }
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); goRef.current(-1); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().catch(() => {});
  }

  const step = state?.step ?? 0;
  const rows = state?.rows ?? [];
  const top = rows.filter((r) => r.pos <= TOP);
  const rest = rows.filter((r) => r.pos > TOP);
  const control = !!state?.canControl;
  const current = step >= 1 && step <= TOP ? rows.find((r) => r.pos === TOP + 1 - step) : undefined;
  // How many places the top table has: fewer when there are fewer than 5 players.
  const slots = Math.min(TOP, Math.max(top.length, ...rows.map((r) => r.pos), current ? TOP : 0));

  let body: React.ReactNode;
  if (!state || step === 0 || (step <= TOP && !current)) {
    body = (
      <div className="intro">
        {GIFT}
        <h1>ประกาศผล Christmas Buddy</h1>
        <p>ใครทำภารกิจให้ buddy ได้คะแนนสูงสุด?</p>
      </div>
    );
  } else if (current) {
    body = (
      <>
        <section key={current.pos} className={`spot pop${current.pos === 1 ? " first" : ""}`}>
          <Avatar r={current} />
          <div className="lab">อันดับที่ {current.rank}</div>
          <div className="name">{current.name}</div>
          <div className="pts">{current.score} คะแนน</div>
        </section>
        <section className="board">
          <h2>{TOP} อันดับแรก</h2>
          {Array.from({ length: slots }, (_, i) => i + 1).map((pos) => {
            const r = top.find((x) => x.pos === pos);
            return r ? <RowView key={pos} r={r} /> : <RowView key={pos} r={{ pos, rank: pos, name: "", picture: null, score: 0 }} hide />;
          })}
        </section>
      </>
    );
  } else {
    body = (
      <section className="rest">
        <div className="top5">{top.map((r) => <RowView key={r.pos} r={r} />)}</div>
        <h2>ขอบคุณทุกคนที่ร่วมสนุก</h2>
        <div className="grid">
          {rest.map((r, i) => <RowView key={r.pos} r={r} compact delay={i * 40} />)}
        </div>
      </section>
    );
  }

  return (
    <div className="scr" onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) go(1); }}
      style={{ cursor: control && step < (state?.lastStep ?? 0) ? "pointer" : undefined }}>
      <canvas ref={canvas} />
      <main className="stage">{body}</main>
      {offline && <div className="off">กำลังเชื่อมต่อใหม่…</div>}
      <div className="ctl">
        {control && <button onClick={() => go(-1)} disabled={busy || step <= 0}>ย้อน</button>}
        {control && <button onClick={() => go(1)} disabled={busy || step >= (state?.lastStep ?? 0)}>ถัดไป</button>}
        <button onClick={fullscreen}>เต็มจอ</button>
      </div>
    </div>
  );
}
