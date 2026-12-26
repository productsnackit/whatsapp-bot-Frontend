import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import "./styles.css";

/* The gate tablet, in place of the paper registers: Attendance, Visitors, Stock inward / outward,
   each with a photo. No login: open the private tablet link from the dashboard (Gate Register →
   Tablet link, /?gate=<key>) once; the tablet remembers it. Server: gateRegister.js. */

const API = axios.create({ baseURL: "https://whatsapp-bot-backend-b3nb.onrender.com", timeout: 60000 });
const KEY = "gateKey";
const rupees = (n) => `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const time = (at) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };

function useBrandFont() {
  useEffect(() => {
    if (document.getElementById("nx-font")) return;
    const link = document.createElement("link");
    link.id = "nx-font";
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800;900&display=swap";
    document.head.appendChild(link);
  }, []);
}

// A picture (camera frame or chosen file) → a JPEG of at most 1024 px.
function toJpeg(source, width, height, mirror = false) {
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (mirror) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.72);
}

// The camera: live picture, Take photo, Retake. Falls back to the tablet's own camera app.
/* Short beep for the photo countdown (no sound file needed). */
let audioCtx = null;
function beep(freq, secs) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.25, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + secs);
    o.connect(g).connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + secs);
  } catch { /* no sound on this device */ }
}

function Camera({ facing: startFacing = "user", photo, onPhoto, label = "Photo" }) {
  const video = useRef(null);
  const stream = useRef(null);
  const fileInput = useRef(null);
  const [facing, setFacing] = useState(startFacing);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState(0); // 3-2-1 countdown so a guard holding a paper doesn't need to tap

  useEffect(() => {
    if (photo) return undefined;
    let stopped = false;
    setReady(false);
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) { setError("This browser can't open the camera here."); return undefined; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false })
      .then((s) => {
        if (stopped) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (video.current) { video.current.srcObject = s; video.current.play().catch(() => {}); }
      })
      .catch(() => setError("Camera not allowed. Allow the camera for this site, or use the button below."));
    return () => { stopped = true; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  }, [facing, photo]);

  const take = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    onPhoto(toJpeg(v, v.videoWidth, v.videoHeight, facing === "user"));
  };
  // Countdown: tap once, hold the invoice / DC up to the camera, the photo is taken at 0.
  useEffect(() => {
    if (!count) return undefined;
    beep(count === 1 ? 660 : 520, 0.12);
    const t = setTimeout(() => {
      if (count > 1) { setCount(count - 1); return; }
      setCount(0);
      beep(990, 0.25);
      take();
    }, 1000);
    return () => clearTimeout(t);
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (photo || !ready) setCount(0); }, [photo, ready]);

  const fromFile = (file) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => { onPhoto(toJpeg(img, img.naturalWidth, img.naturalHeight)); URL.revokeObjectURL(img.src); };
    img.src = URL.createObjectURL(file);
  };

  return (
    <div className="gt-cam">
      <div className="gt-cam-label">{label}</div>
      <div className={`gt-cam-box${facing === "user" && !photo ? " is-mirror" : ""}`}>
        {photo ? <img src={photo} alt={label} /> : <video ref={video} playsInline muted onLoadedData={() => setReady(true)} />}
        {!photo && error && <div className="gt-cam-error">{error}</div>}
        {!photo && count > 0 && <div className="gt-cam-count" key={count}>{count}<small>Hold it steady</small></div>}
      </div>
      <div className="gt-cam-actions">
        {photo ? <button type="button" className="gt-btn is-ghost" onClick={() => onPhoto("")}>↺ Retake</button> : <>
          <button type="button" className="gt-btn is-gold" onClick={take} disabled={!ready}>📸 Take photo</button>
          {count > 0
            ? <button type="button" className="gt-btn is-ghost" onClick={() => setCount(0)}>✕ Stop</button>
            : <button type="button" className="gt-btn is-ghost" onClick={() => setCount(3)} disabled={!ready} title="Take the photo after 3 seconds">⏱ 3 sec</button>}
          <button type="button" className="gt-btn is-ghost" onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))} title="Switch camera">🔄</button>
        </>}
        {!photo && error && <button type="button" className="gt-btn is-ghost" onClick={() => fileInput.current?.click()}>Open camera</button>}
        <input ref={fileInput} type="file" accept="image/*" capture={facing === "user" ? "user" : "environment"} hidden onChange={(e) => fromFile(e.target.files?.[0])} />
      </div>
    </div>
  );
}

/* Keep the screen on while the gate app is open (it only sleeps with the power button).
   The browser lets go of the lock when the app is hidden or the screen is switched off, so it is
   taken again whenever the app comes back and on any touch. */
function useScreenAwake() {
  const [awake, setAwake] = useState(null); // null = checking, true = on, false = not possible here
  useEffect(() => {
    if (!("wakeLock" in navigator)) { setAwake(false); return undefined; }
    let lock = null;
    let stopped = false;
    const take = async () => {
      if (stopped || document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request("screen");
        setAwake(true);
        lock.addEventListener("release", () => { if (!stopped && document.visibilityState === "visible") setTimeout(take, 1000); });
      } catch {
        setAwake(false);
      }
    };
    take();
    const again = () => take();
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    window.addEventListener("pointerdown", again);
    const t = setInterval(again, 60000);
    return () => {
      stopped = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
      window.removeEventListener("pointerdown", again);
      lock?.release().catch(() => {});
    };
  }, []);
  return awake;
}

/* ---------- Kiosk mode: full screen, nothing else on screen, PIN to leave ---------- */
const KIOSK = "gateKiosk";
const fullEl = () => document.fullscreenElement || document.webkitFullscreenElement;
const canFull = () => Boolean(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
const goFull = () => {
  const el = document.documentElement;
  try { const p = (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el, { navigationUI: "hide" }); p?.catch?.(() => {}); } catch { /* not allowed here */ }
};
const leaveFull = () => { try { if (fullEl()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); } catch { /* already out */ } };

function useKioskGuards(on) {
  const [lostFull, setLostFull] = useState(false);
  useEffect(() => {
    document.body.classList.toggle("gt-kiosk-on", on);
    if (!on) { setLostFull(false); return undefined; }
    const onFull = () => setLostFull(canFull() && !fullEl());
    const noMenu = (e) => e.preventDefault();
    const stay = () => window.history.pushState(null, "", window.location.href);
    const noLeave = (e) => { if (window.__allowLeave) return; e.preventDefault(); e.returnValue = ""; }; // our own updates may reload
    const noKeys = (e) => { if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && ["r", "w", "t", "n", "l"].includes(e.key.toLowerCase()))) e.preventDefault(); };
    stay();
    onFull();
    document.addEventListener("fullscreenchange", onFull);
    document.addEventListener("webkitfullscreenchange", onFull);
    document.addEventListener("contextmenu", noMenu);
    window.addEventListener("popstate", stay);
    window.addEventListener("beforeunload", noLeave);
    window.addEventListener("keydown", noKeys);
    return () => {
      document.body.classList.remove("gt-kiosk-on");
      document.removeEventListener("fullscreenchange", onFull);
      document.removeEventListener("webkitfullscreenchange", onFull);
      document.removeEventListener("contextmenu", noMenu);
      window.removeEventListener("popstate", stay);
      window.removeEventListener("beforeunload", noLeave);
      window.removeEventListener("keydown", noKeys);
    };
  }, [on]);
  return lostFull;
}

// A number pad for the kiosk PIN.
function PinPad({ title, line, onDone, onCancel, busy, error }) {
  const [pin, setPin] = useState("");
  const press = (k) => setPin((p) => (k === "⌫" ? p.slice(0, -1) : p.length < 6 ? p + k : p));
  useEffect(() => { if (error) setPin(""); }, [error]);
  return (
    <div className="gt-pin-wrap">
      <div className="gt-pin">
        <h3>{title}</h3>
        {line && <p>{line}</p>}
        <div className="gt-pin-dots">{Array.from({ length: Math.max(4, pin.length) }, (_, i) => <span key={i} className={i < pin.length ? "is-on" : ""} />)}</div>
        {error && <div className="gt-error">{error}</div>}
        <div className="gt-pin-keys">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0"].map((k) => <button key={k} type="button" onClick={() => press(k)}>{k}</button>)}
          <button type="button" className="is-ok" disabled={pin.length < 4 || busy} onClick={() => onDone(pin)}>{busy ? "…" : "OK"}</button>
        </div>
        <button type="button" className="gt-pin-cancel" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// The tablet's battery (Chrome / Android; other browsers don't tell it).
function useBattery() {
  const [battery, setBattery] = useState(null);
  useEffect(() => {
    if (!navigator.getBattery) return undefined;
    let b = null;
    const read = () => b && setBattery({ level: Math.round(b.level * 100), charging: b.charging });
    navigator.getBattery().then((x) => {
      b = x;
      read();
      b.addEventListener("levelchange", read);
      b.addEventListener("chargingchange", read);
    }).catch(() => {});
    return () => { if (b) { b.removeEventListener("levelchange", read); b.removeEventListener("chargingchange", read); } };
  }, []);
  return battery;
}

function Battery() {
  const b = useBattery();
  if (!b) return null;
  const low = b.level <= 20 && !b.charging;
  return (
    <span className={`gt-battery${low ? " is-low" : ""}${b.charging ? " is-charging" : ""}`} title={b.charging ? "Charging" : "On battery"}>
      <span className="gt-battery-body"><span style={{ width: `${b.level}%` }} /></span>
      <b>{b.level}%</b>{b.charging && <span className="gt-battery-bolt">⚡</span>}
    </span>
  );
}

/* Is the tablet online? The browser says if it is on a network; a tiny check every 30 s
   (a small file from our own site, not the backend) tells if the internet really works. */
function useNetwork() {
  const read = () => {
    const c = navigator.connection;
    return { online: navigator.onLine, type: c?.type || "", eff: c?.effectiveType || "" };
  };
  const [net, setNet] = useState(read);
  const [reach, setReach] = useState(true);
  useEffect(() => {
    const upd = () => setNet(read());
    const check = () => {
      if (!navigator.onLine) { setReach(false); return; }
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
      fetch(`/favicon.svg?net=${Date.now()}`, { cache: "no-store", signal: ctl.signal })
        .then((r) => setReach(r.ok)).catch(() => setReach(false)).finally(() => clearTimeout(t));
    };
    const on = () => { upd(); check(); };
    window.addEventListener("online", on); window.addEventListener("offline", on);
    navigator.connection?.addEventListener?.("change", on);
    check(); const iv = setInterval(check, 30000);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", on); navigator.connection?.removeEventListener?.("change", on); clearInterval(iv); };
  }, []);
  return { ...net, ok: net.online && reach };
}

function Network() {
  const n = useNetwork();
  const mobile = n.type === "cellular";
  const label = !n.online ? "No Wi-Fi" : !n.ok ? "No internet" : mobile ? "Mobile data" : "Wi-Fi";
  const bars = !n.ok ? 0 : n.eff === "slow-2g" || n.eff === "2g" ? 1 : n.eff === "3g" ? 2 : 3;
  return (
    <span className={`gt-net${n.ok ? "" : " is-off"}`} title={n.ok ? "Connected" : "Not connected: entries cannot be saved until it comes back"}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M2 8.5a15 15 0 0 1 20 0" className={bars >= 3 ? "on" : ""} />
        <path d="M5.5 12a10 10 0 0 1 13 0" className={bars >= 2 ? "on" : ""} />
        <path d="M9 15.5a5 5 0 0 1 6 0" className={bars >= 1 ? "on" : ""} />
        <circle cx="12" cy="19" r="1.6" className={n.ok ? "dot on" : "dot"} />
        {!n.ok && <path d="M4 3 L20 21" className="cut" />}
      </svg>
      <b>{label}</b>
    </span>
  );
}

function Header({ onHome, title, awake, kiosk, onKiosk, onUnlock }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  return (
    <header className="gt-bar">
      <button type="button" className="gt-brand" onClick={onHome}>
        <span className="nxa-mark"><img src="/brand-mark.png" alt="Snackit" /></span>
        <span className="gt-brand-text"><span className="nxa-snackit">Snackit</span><small>{title || "Gate Register"}</small></span>
      </button>
      <div className="gt-clock">
        <b>{now.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</b>
        <span>{now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</span>
      </div>
      <div className="gt-bar-user">
        <Network />
        <Battery />
        {kiosk ? <button type="button" className="gt-kiosk-exit" onClick={onUnlock} aria-label="Leave kiosk mode">🔒</button> : <button type="button" className="gt-kiosk-btn" onClick={onKiosk}>🖥️<em> Kiosk mode</em></button>}
        {!kiosk && awake === true && <span className="gt-awake" title="This screen will not go to sleep while the gate app is open">☀️<em> Screen stays on</em></span>}
        {!kiosk && awake === false && <span className="gt-awake is-off" title="This browser can't keep the screen on. Open the app in Chrome, or set the tablet's screen timeout to Never.">🌙<em> Screen may sleep</em></span>}
      </div>
    </header>
  );
}

/* ---------- Picking one of our people: type 3 letters, the names come ---------- */
function NamePicker({ people, value, onChange, placeholder = "Type 3 letters of the name", autoFocus = false }) {
  const [typed, setTyped] = useState("");
  const q = typed.trim().toLowerCase();
  const found = q.length >= 3
    ? people.filter((p) => p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || p.name.toLowerCase().includes(q)).slice(0, 8)
    : [];
  if (value) {
    return (
      <div className="gt-picked">
        <span className="gt-avatar">{value.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
        <div><b>{value.name}</b>{value.role && <small>{value.role}</small>}</div>
        <button type="button" onClick={() => { onChange(null); setTyped(""); }} aria-label="Change">✕</button>
      </div>
    );
  }
  return (
    <div className="gt-picker">
      <input className="gt-input is-big" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} autoComplete="off" />
      {q.length > 0 && q.length < 3 && <small className="gt-picker-hint">Keep typing… {3 - q.length} more letter{3 - q.length === 1 ? "" : "s"}</small>}
      {q.length >= 3 && (
        <div className="gt-picker-list">
          {found.length ? found.map((p) => (
            <button key={p.id} type="button" onClick={() => onChange(p)}>
              <span className="gt-avatar">{p.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
              <b>{p.name}</b>{p.role && <small>{p.role}</small>}
            </button>
          )) : <p className="gt-picker-none">No name matches “{typed.trim()}”.</p>}
        </div>
      )}
    </div>
  );
}
const byName = (list) => [...(list || [])].sort((x, y) => x.name.localeCompare(y.name));

/* ---------- Attendance: Helper / Security (IN or OUT + selfie) or an employee (name only) ---------- */
const CREW = [["helper", "🧰", "Helper"], ["security", "🛡️", "Security"], ["ops", "🚚", "Office - Ops"]];

/* A line for each employee as they check IN or OUT. The tablet walks through the list in a
   shuffled order, so the next person always gets a different one and nobody sees the same
   line again until the whole list has gone round. */
const QUOTES = {
  in: [
    "Small steps every day add up to big things.",
    "Today is a fresh start. Make it count.",
    "Great work begins with showing up. You're here!",
    "Every machine we fill makes someone's day a little better.",
    "Do one thing today that makes you proud.",
    "Teamwork makes the dream work. Let's go!",
    "Your energy sets the tone for the whole team.",
    "Progress, not perfection.",
    "Be the reason someone smiles today.",
    "Good things happen to those who hustle.",
    "Start strong, finish stronger.",
    "Focus on the step in front of you, not the whole staircase.",
    "Discipline today, results tomorrow.",
    "A positive mindset is half the work done.",
    "Make today so good that yesterday gets jealous.",
    "Big goals, small steps, every single day.",
    "You bring something no one else can.",
    "The secret of getting ahead is getting started.",
    "Done is better than perfect. Let's get things done.",
    "Every expert was once a beginner. Keep learning.",
    "Stay curious, stay hungry, stay snacking.",
    "Quality is doing it right when no one is watching.",
    "Little by little, a little becomes a lot.",
    "Believe you can and you're halfway there.",
    "Work hard, stay humble, be kind.",
    "Your best work is still ahead of you.",
    "One good day at a time.",
    "Hard work beats talent when talent doesn't work hard.",
    "Make it happen. Shock everyone.",
    "Success is the sum of small efforts, repeated daily.",
  ],
  out: [
    "Great job today. Rest well, you've earned it.",
    "Thank you for everything you did today.",
    "Another day done, another step forward.",
    "Go home proud. Today counted.",
    "Rest is part of the work. See you tomorrow!",
    "You made a difference today. Thank you!",
    "Switch off, recharge, come back stronger.",
    "Well done! Enjoy your evening.",
    "Today's effort is tomorrow's success.",
    "Be proud of how far you've come today.",
    "Time to relax. The machines are in good hands.",
    "Every day you show up, the team gets stronger.",
    "Leave the work here, take the smile home.",
    "Thanks for being part of Team Snackit.",
    "Good work deserves a good rest.",
    "Tomorrow is another chance to do great things.",
    "You did your part. Now enjoy your time.",
    "Home safe, rest easy, see you soon.",
    "Small wins today, big wins tomorrow.",
    "Your hard work doesn't go unnoticed. Thank you!",
    "Recharge your batteries. You're our best snack!",
    "Finished strong. Have a lovely evening.",
    "Take care of yourself. You matter.",
    "The day is done, but the good work stays.",
    "Spend time with the people who make you smile.",
    "Rest your mind. Great ideas come after a break.",
    "Thank you for your patience and effort today.",
    "Done for today. Be kind to yourself.",
    "Today you moved us forward. See you tomorrow!",
    "Drive safe and get home well.",
  ],
};
function nextQuote(kind) {
  const list = QUOTES[kind] || QUOTES.in;
  const key = `gate_quotes_${kind}`;
  let state;
  try { state = JSON.parse(localStorage.getItem(key) || "null"); } catch { state = null; }
  if (!state || !Array.isArray(state.order) || state.order.length !== list.length || state.at >= list.length) {
    const order = list.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    if (state?.last != null && order[0] === state.last) [order[0], order[1]] = [order[1], order[0]];
    state = { order, at: 0 };
  }
  const n = state.order[state.at];
  try { localStorage.setItem(key, JSON.stringify({ order: state.order, at: state.at + 1, last: n })); } catch { /* private mode */ }
  return list[n];
}

function Attendance({ api, today, onDone, onBack }) {
  const [crew, setCrew] = useState(""); // "helper" | "security" | "ops" | ""
  const [crewKind, setCrewKind] = useState(""); // "in" | "out"
  const [person, setPerson] = useState(null);
  const [photo, setPhoto] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const staff = byName(today?.staff).filter((p) => p.team !== "ops");
  const opsTeam = byName(today?.staff).filter((p) => p.team === "ops");
  const ops = crew === "ops"; // Office - Ops: their name from the ops list, then a selfie
  const next = person?.last?.kind === "in" ? "out" : "in";
  // Checked OUT already today → done for the day (IN again only after midnight).
  const dayOver = person?.last?.kind === "out";
  const dayOverText = dayOver ? `You already checked OUT today at ${time(person.last.at)}. You can check IN again tomorrow.` : "";
  const ok = ops ? Boolean(person) && Boolean(photo) && !dayOver : crew ? crewKind && photo : Boolean(person) && !dayOver;
  const reset = () => { setCrew(""); setCrewKind(""); setPerson(null); setPhoto(""); setError(""); };
  const crewLabel = CREW.find(([k]) => k === crew)?.[2] || "";

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const named = !crew || ops;
      const { data } = await api.post("/gate/attendance", ops ? { staff_id: person.id, kind: next, photo } : crew ? { role: crew, kind: crewKind, photo } : { staff_id: person.id, kind: next });
      onDone({ title: named ? `${data.kind === "in" ? greeting() : "Goodbye"}, ${data.name.split(" ")[0]}!` : `${data.kind === "in" ? greeting() : "Goodbye"}!`, line: data.kind === "in" ? "Checked IN ✅" : "Checked OUT 👋", photo: crew ? photo : "", quote: named ? nextQuote(data.kind) : "" });
    } catch (err) {
      setError(err.response?.data?.error || "Could not save. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  };

  const doneButton = (
    <button type="button" className={`gt-btn is-big ${(crew && !ops ? crewKind : next) === "out" ? "is-out" : "is-in"}`} disabled={!ok || busy} onClick={save}>
      {busy ? "Saving…" : (!crew || ops) && dayOver ? "🌙 Done for today" : ops ? (!person ? "Find your name" : !photo ? "Take your selfie" : next === "in" ? "✅ Done · Check IN" : "👋 Done · Check OUT") : crew ? (!crewKind ? "Tap IN or OUT" : !photo ? "Take your selfie" : crewKind === "in" ? "✅ Done · Check IN" : "👋 Done · Check OUT") : !person ? "Find your name" : next === "in" ? "✅ Done · Check IN" : "👋 Done · Check OUT"}
    </button>
  );

  return (
    <section className="gt-screen gt-rise">
      <div className="gt-screen-head"><button type="button" className="gt-back" onClick={crew || person ? reset : onBack}>‹ Back</button><h2>Attendance</h2></div>
      {crew ? (
        <div className="gt-two">
          <div className="gt-form">
            <div className="gt-crew-chip">{CREW.find(([k]) => k === crew)[1]} {crewLabel}</div>
            {ops ? <>
              <div className="gt-step"><span>1</span>Find your name</div>
              {!opsTeam.length ? <p className="gt-empty">No Office - Ops names yet. Add them on the dashboard (Gate Register → Staff).</p>
                : <NamePicker people={opsTeam} value={person} onChange={(p) => { setPerson(p); setError(""); }} placeholder="🔍 Type the first 3 letters of your name" />}
              {person && dayOver && <div className="gt-mark is-done">🌙 {dayOverText}</div>}
              {person && !dayOver && <p className="gt-hint">This will mark you <b>{next === "in" ? "IN" : "OUT"}</b>{person.last?.kind === "in" ? ` (IN since ${time(person.last.at)})` : ""}.</p>}
            </> : <>
            <div className="gt-step"><span>1</span>Coming in or going out?</div>
            <div className="gt-inout">
              <button type="button" className={`is-in${crewKind === "in" ? " is-on" : ""}`} onClick={() => setCrewKind("in")}><span>➡️</span>IN</button>
              <button type="button" className={`is-out${crewKind === "out" ? " is-on" : ""}`} onClick={() => setCrewKind("out")}><span>⬅️</span>OUT</button>
            </div>
            </>}
            <div className="gt-step"><span>2</span>Take a selfie</div>
            <p className="gt-hint">Look at the camera and tap <b>Take photo</b>. The selfie shows who it was.</p>
            {error && <div className="gt-error">{error}</div>}
            {doneButton}
          </div>
          <Camera facing="user" photo={photo} onPhoto={setPhoto} label="Selfie *" />
        </div>
      ) : (
        <div className="gt-att">
          <div className="gt-crew">
            {CREW.map(([k, icon, label]) => (
              <button key={k} type="button" className="gt-crew-card" onClick={() => { reset(); setCrew(k); }}>
                <span>{icon}</span><b>{label}</b><small>{k === "ops" ? "Your name + selfie" : "IN / OUT + selfie"}</small>
              </button>
            ))}
          </div>
          <div className="gt-or"><span>or, employees</span></div>
          {!staff.length ? <p className="gt-empty">No employees yet.</p> : (
            <NamePicker people={staff} value={person} onChange={(p) => { setPerson(p); setError(""); }} placeholder="🔍 Type the first 3 letters of your name" />
          )}
          {person && (dayOver ? <div className="gt-mark is-done">🌙 {dayOverText}</div> : <div className={`gt-mark is-${next}`}>{next === "in" ? "You will be checked IN" : "You will be checked OUT"}</div>)}
          {error && <div className="gt-error">{error}</div>}
          {person && doneButton}
        </div>
      )}
    </section>
  );
}

/* ---------- Visitors: visitor / vendor / samples / delivery person ---------- */
const VISITOR_KINDS = [["visitor", "🙋 Visitor"], ["vendor", "🛠️ Vendor"], ["samples", "🎁 Samples"], ["delivery", "🛵 Delivery person"]];
const PURPOSES = {
  visitor: ["Meeting", "Interview", "Personal visit", "Other"],
  vendor: ["Supply / stock", "Payment / accounts", "Sales meeting", "Service / repair", "Other"],
  samples: ["Giving product samples", "Collecting samples", "Sample feedback", "Other"],
  delivery: ["Courier / parcel", "Blinkit / Zepto / Instamart", "Food delivery", "Stock delivery", "Documents", "Other"],
};

function Visitors({ api, today, onDone, onBack, reload }) {
  const [tab, setTab] = useState("new");
  const [form, setForm] = useState({ kind: "visitor", name: "", phone: "", email: "", company: "", purpose: "", meet: "", vehicle: "" });
  const [host, setHost] = useState(null);
  const [hostOther, setHostOther] = useState(false);
  const [photo, setPhoto] = useState("");
  const [known, setKnown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const inside = today?.visitors_inside || [];
  const staff = byName(today?.staff);
  const samples = form.kind === "samples";
  const delivery = form.kind === "delivery";
  // Delivery people need no photo, except a courier / parcel (the photo is of the courier).
  const courier = delivery && form.purpose === "Courier / parcel";
  const noPhoto = delivery && !courier;
  const digits = form.phone.replace(/\D/g, "");
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
  const contactOk = samples ? (digits.length === 10 || (!digits && emailOk)) && (!form.email.trim() || emailOk) : digits.length === 10;
  const ok = form.name.trim() && contactOk && form.purpose && (!samples || form.company.trim()) && (noPhoto || photo);

  // A returning visitor: their phone number fills in the rest.
  useEffect(() => {
    if (digits.length !== 10) { setKnown(false); return undefined; }
    let gone = false;
    api.get("/gate/visitors/known", { params: { phone: digits } }).then(({ data }) => {
      if (gone || !data) return;
      setKnown(true);
      setForm((f) => ({ ...f, name: f.name || data.name, company: f.company || data.company || "", vehicle: f.vehicle || data.vehicle || "" }));
    }).catch(() => {});
    return () => { gone = true; };
  }, [api, digits]);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/gate/visitors", { ...form, meet: hostOther ? form.meet : host?.name || "", photo: noPhoto ? "" : photo });
      const who = VISITOR_KINDS.find(([k]) => k === data.kind)?.[1].split(" ").slice(1).join(" ") || "Visitor";
      onDone({ title: `Welcome, ${data.name.split(" ")[0]}!`, line: `${who} checked in${data.meet ? ` · to meet ${data.meet}` : ""}`, photo: noPhoto ? "" : photo });
    } catch (err) {
      setError(err.response?.data?.error || "Could not save. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  };
  const checkOut = async (v) => {
    if (!window.confirm(`Check out ${v.name}?`)) return;
    try { await api.post(`/gate/visitors/${v.id}/out`); reload(); } catch (err) { alert(err.response?.data?.error || "Could not check out"); }
  };

  const need = ["name", samples ? "mobile or email" : "mobile number", samples && "company", "purpose", !noPhoto && "photo"].filter(Boolean);
  return (
    <section className="gt-screen gt-rise">
      <div className="gt-screen-head">
        <button type="button" className="gt-back" onClick={onBack}>‹ Back</button><h2>Visitors</h2>
        <div className="gt-tabs">
          <button type="button" className={tab === "new" ? "is-on" : ""} onClick={() => setTab("new")}>Check in</button>
          <button type="button" className={tab === "inside" ? "is-on" : ""} onClick={() => setTab("inside")}>Inside now ({inside.length}) · Check out</button>
        </div>
      </div>
      {tab === "inside" ? (
        !inside.length ? <p className="gt-empty">No visitors inside right now.</p> : (
          <div className="gt-visitors">
            {inside.map((v) => (
              <div key={v.id} className="gt-visitor">
                {v.photo ? <img src={v.photo} alt="" /> : <span className="gt-avatar">{v.name[0]}</span>}
                <div><b>{v.name}</b><small>{[VISITOR_KINDS.find(([k]) => k === v.kind)?.[1], v.company, v.purpose, v.meet && `meets ${v.meet}`].filter(Boolean).join(" · ")}</small><em>In at {time(v.in_at)}{v.vehicle ? ` · ${v.vehicle}` : ""}</em></div>
                <button type="button" className="gt-btn is-out" onClick={() => checkOut(v)}>Check out</button>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="gt-two">
          <div className="gt-form">
            <div className="gt-field">Who is coming? *
              <div className="gt-seg">{VISITOR_KINDS.map(([k, l]) => <button key={k} type="button" className={form.kind === k ? "is-on" : ""} onClick={() => setForm((f) => ({ ...f, kind: k, purpose: "" }))}>{l}</button>)}</div>
            </div>
            {samples ? (
              <div className="gt-row">
                <label>Mobile number<input className="gt-input" inputMode="numeric" value={form.phone} onChange={set("phone")} placeholder="10-digit mobile" maxLength={14} />{known && <small className="gt-known">✓ Visited before · details filled in</small>}</label>
                <label>or Email (Gmail)<input className="gt-input" type="email" inputMode="email" value={form.email} onChange={set("email")} placeholder="name@gmail.com" autoComplete="off" /></label>
              </div>
            ) : (
              <label>Mobile number *<input className="gt-input" inputMode="numeric" value={form.phone} onChange={set("phone")} placeholder="10-digit mobile" maxLength={14} />{known && <small className="gt-known">✓ Visited before · details filled in</small>}</label>
            )}
            {samples && <small className="gt-hint is-tight">Mobile number or email: one of the two is needed.</small>}
            <div className="gt-row">
              <label>Name *<input className="gt-input" value={form.name} onChange={set("name")} placeholder="Full name" /></label>
              <label>{samples ? "Company *" : "Company"}<input className="gt-input" value={form.company} onChange={set("company")} placeholder={delivery ? "e.g. Blue Dart, Swiggy" : samples ? "Samples from which company" : "Which company"} /></label>
            </div>
            <label>Purpose of visit *
              <select className="gt-input" value={form.purpose} onChange={set("purpose")}>
                <option value="">— Select purpose —</option>
                {PURPOSES[form.kind].map((p) => <option key={p}>{p}</option>)}
              </select>
            </label>
            <div className="gt-field">Host (whom to meet)
              {hostOther ? (
                <div className="gt-inline"><input className="gt-input" value={form.meet} onChange={set("meet")} placeholder="Name of the person" autoFocus /><button type="button" className="gt-btn is-ghost" onClick={() => { setHostOther(false); setForm((f) => ({ ...f, meet: "" })); }}>Our staff</button></div>
              ) : (
                <>
                  <NamePicker people={staff} value={host} onChange={setHost} placeholder="Type 3 letters of the host's name" />
                  {!host && <button type="button" className="gt-link-btn" onClick={() => setHostOther(true)}>Someone not on the list?</button>}
                </>
              )}
            </div>
            <label>Vehicle no. (optional)<input className="gt-input" value={form.vehicle} onChange={set("vehicle")} placeholder="KA 01 AB 1234" /></label>
          </div>
          <div className="gt-confirm">
            {noPhoto ? <div className="gt-nophoto"><span>🛵</span><b>No photo needed</b><small>{form.purpose ? `for ${form.purpose.toLowerCase()}` : "for delivery people (only a courier / parcel needs one)"}</small></div> : <Camera facing="user" photo={photo} onPhoto={setPhoto} label={courier ? "Courier photo *" : "Photo *"} />}
            {error && <div className="gt-error">{error}</div>}
            <button type="button" className="gt-btn is-big is-in" disabled={!ok || busy} onClick={save}>{busy ? "Saving…" : "✅ Done · Check in"}</button>
            {!ok && <p className="gt-hint">Needed: {need.join(", ")}.</p>}
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------- Stock and Returns, inward / outward (the same form) ---------- */
const GOODS = {
  stock: { title: "Stock In / Out", in: "⬇️ Stock Inward (coming in)", out: "⬆️ Stock Outward (going out)", saved: "Stock" },
  return: { title: "Returns In / Out", in: "↩️ Return Inward (coming back to us)", out: "↪️ Return Outward (going back)", saved: "Return" },
};

function Goods({ api, today, category, onDone, onBack }) {
  const G = GOODS[category];
  const [direction, setDirection] = useState("in");
  const [sub, setSub] = useState("");
  const inward = direction === "in";
  const needSub = category === "return" && !inward;
  const isReturn = category === "return"; // returns: photos and DC / invoice no. optional
  const [form, setForm] = useState({ party: "", driver: "", driver_phone: "", cases: "", amount: "", doc_no: "", vehicle: "", notes: "" });
  const [handler, setHandler] = useState(null);
  const [photos, setPhotos] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const num = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value.replace(key === "cases" ? /\D/g : /[^\d.]/g, "") }));
  const ok = form.party.trim() && form.driver.trim() && [0, 10].includes(form.driver_phone.replace(/\D/g, "").length) && Number(form.cases) > 0 && (isReturn || Number(form.amount) > 0) && (isReturn || photos[0]) && (!needSub || sub);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/gate/stock", { category, direction, sub: needSub ? sub : undefined, ...form, staff: handler?.name || "", photos: photos.filter(Boolean) });
      onDone({ title: `${G.saved} ${inward ? "inward" : "outward"} saved`, line: `${data.party} · ${data.cases} case${data.cases === 1 ? "" : "s"}${data.amount != null ? ` · ${rupees(data.amount)}` : ""}${data.sub ? ` · ${data.sub === "expired" ? "Expired" : "Regular stock"}` : ""}`, photo: photos[0] });
    } catch (err) {
      setError(err.response?.data?.error || "Could not save. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="gt-screen gt-rise">
      <div className="gt-screen-head"><button type="button" className="gt-back" onClick={onBack}>‹ Back</button><h2>{G.title}</h2></div>
      <div className="gt-two">
        <div className="gt-form">
          <label>Inward or outward? *
            <select className={`gt-input is-big is-dir-${direction}`} value={direction} onChange={(e) => { setDirection(e.target.value); setSub(""); setPhotos(["", ""]); }}>
              <option value="in">{G.in}</option>
              <option value="out">{G.out}</option>
            </select>
          </label>
          {needSub && (
            <div className="gt-field">What is going back? *
              <div className="gt-seg is-two">
                <button type="button" className={sub === "regular" ? "is-on" : ""} onClick={() => setSub("regular")}>📦 Regular stock</button>
                <button type="button" className={sub === "expired" ? "is-on is-warn" : ""} onClick={() => setSub("expired")}>⏰ Expired</button>
              </div>
            </div>
          )}
          <label>{inward ? "From distributor / company *" : "To distributor / company *"}
            <input className="gt-input" list="gt-parties" value={form.party} onChange={set("party")} placeholder={inward ? "Who sent the goods" : "Where the goods are going"} />
          </label>
          <datalist id="gt-parties">{(today?.parties || []).map((p) => <option key={p} value={p} />)}</datalist>
          <div className="gt-row">
            <label>{inward ? "Delivered by (name) *" : "Taken by (name) *"}<input className="gt-input" value={form.driver} onChange={set("driver")} placeholder="Delivery person's name" /></label>
            <label>Mobile number (optional)<input className="gt-input" inputMode="numeric" value={form.driver_phone} onChange={set("driver_phone")} placeholder="10-digit mobile" maxLength={14} /></label>
          </div>
          <div className="gt-row">
            <label>How many cases? *<input className="gt-input is-num" inputMode="numeric" value={form.cases} onChange={num("cases")} placeholder="0" /></label>
            <label>{isReturn ? "Amount value (₹) (optional)" : "Amount value (₹) *"}<input className="gt-input is-num" inputMode="decimal" value={form.amount} onChange={num("amount")} placeholder="₹ as on the invoice" /></label>
          </div>
          <div className="gt-row">
            <label>{isReturn ? "Invoice / DC no. (optional)" : "Invoice / DC no."}<input className="gt-input" value={form.doc_no} onChange={set("doc_no")} placeholder="On the bill or challan" /></label>
            <label>Vehicle no. (optional)<input className="gt-input" value={form.vehicle} onChange={set("vehicle")} placeholder="KA 01 AB 1234" /></label>
          </div>
          <div className="gt-field">{inward ? "Received by" : "Sent by"}<NamePicker people={byName(today?.staff)} value={handler} onChange={setHandler} /></div>
          <label>Notes<input className="gt-input" value={form.notes} onChange={set("notes")} placeholder="Damage, shortage, anything to note" /></label>
        </div>
        <div className="gt-confirm">
          {inward ? <Camera facing="environment" photo={photos[0]} onPhoto={(p) => setPhotos([p, ""])} label={isReturn ? "DC photo (optional)" : "Invoice / DC photo *"} key="cam-inv" /> : <>
          <Camera facing="environment" photo={photos[0]} onPhoto={(p) => setPhotos((list) => [p, list[1]])} label={isReturn ? "Goods photo (optional)" : "Goods photo *"} key="cam-goods" />
          {photos[0] && <Camera facing="environment" photo={photos[1]} onPhoto={(p) => setPhotos((list) => [list[0], p])} label="Invoice / DC photo (optional)" />}
          </>}
          {error && <div className="gt-error">{error}</div>}
          <button type="button" className={`gt-btn is-big ${inward ? "is-in" : "is-out"}`} disabled={!ok || busy} onClick={save}>{busy ? "Saving…" : `✅ Done · Save ${inward ? "inward" : "outward"}`}</button>
          {!ok && <p className="gt-hint">Needed: {[needSub && "regular or expired", "distributor / company", "delivery person's name", ![0, 10].includes(form.driver_phone.replace(/\D/g, "").length) && "a full 10-digit mobile (or leave it empty)", "cases", !isReturn && "amount", !isReturn && (inward ? "invoice / DC photo" : "goods photo")].filter(Boolean).join(", ")}.</p>}
        </div>
      </div>
    </section>
  );
}

/* ---------- Assets inward / outward: a machine, a device or a SIM ---------- */
const DEVICES = ["VENDVITOR", "WENDOR", "VENDIKIN"];
const BRANDS = ["Seaga", "TCN 10 XL", "TCN-22"];
const ASSETS = [["machine", "🗄️ Machine"], ["device", "💻 Device"], ["sim", "📶 SIM"], ["part", "🔧 Machine parts"], ["other", "📦 Others"]];

function Assets({ api, today, onDone, onBack }) {
  const [direction, setDirection] = useState("in");
  const [asset, setAsset] = useState("machine");
  const inward = direction === "in";
  const machine = asset === "machine";
  const blank = { brand: "", has_device: "", serial: "", vendor_device_id: "", vendor: "", connectivity: "", sim_number: "", device_name: "", company: "", person: "", person_phone: "", vehicle: "", notes: "" };
  const [form, setForm] = useState(blank);
  const [handler, setHandler] = useState(null);
  const [photos, setPhotos] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const phoneOk = !form.person_phone || form.person_phone.replace(/\D/g, "").length === 10;
  const withDevice = form.has_device === "yes";
  const ok = (machine
    ? form.brand && form.has_device && form.serial.trim() && (!withDevice || (form.vendor && form.vendor_device_id.trim() && form.connectivity && (form.connectivity !== "sim" || form.sim_number.trim())))
    : (asset === "sim" ? form.sim_number.trim() : form.device_name.trim()) && form.person.trim())
    && form.company.trim() && phoneOk && photos[0] && (!machine || form.vehicle.trim());
  const thing = { machine: "machine", device: "device", sim: "SIM", part: "part", other: "item" }[asset];
  const ASSET_NAME = { machine: "Machine", device: "Device", sim: "SIM", part: "Machine part", other: "Item" };

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/gate/machines", { direction, asset_type: asset, ...form, has_device: machine ? withDevice : undefined, staff: handler?.name || "", photos: photos.filter(Boolean) });
      const what = machine ? [data.brand, data.serial, data.vendor].filter(Boolean).join(" · ") : asset === "sim" ? `SIM ${data.sim_number}` : data.device_name;
      onDone({ title: `${ASSET_NAME[asset]} ${inward ? "inward" : "outward"} saved`, line: `${what} · ${inward ? "from" : "to"} ${data.company}${data.person && !machine ? ` · ${data.person}` : ""}`, photo: photos[0] });
    } catch (err) {
      setError(err.response?.data?.error || "Could not save. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  };

  const need = machine
    ? ["machine brand", "device yes / no", "serial number", ...(withDevice ? ["which device", "vendor device ID", `SIM or Wi-Fi${form.connectivity === "sim" ? " (and SIM number)" : ""}`] : []), "company", "vehicle no.", inward ? "invoice / DC photo" : "machine photo"]
    : [{ device: "which device", sim: "SIM number", part: "which part", other: "what it is" }[asset], "location", inward ? "who is bringing it" : "who is taking it", inward ? "invoice / DC photo" : `${thing} photo`];
  return (
    <section className="gt-screen gt-rise">
      <div className="gt-screen-head"><button type="button" className="gt-back" onClick={onBack}>‹ Back</button><h2>Assets In / Out</h2></div>
      <div className="gt-two">
        <div className="gt-form">
          <div className="gt-row">
            <label>Inward or outward? *
              <select className={`gt-input is-big is-dir-${direction}`} value={direction} onChange={(e) => { setDirection(e.target.value); setPhotos(["", ""]); }}>
                <option value="in">⬇️ Asset Inward</option>
                <option value="out">⬆️ Asset Outward</option>
              </select>
            </label>
            <label>Which asset? *
              <select className="gt-input is-big" value={asset} onChange={(e) => { setAsset(e.target.value); setForm(blank); setPhotos(["", ""]); setError(""); }}>
                {ASSETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
          </div>
          {machine ? (<>
            <div className="gt-row">
              <label>Machine brand *
                <select className="gt-input" value={form.brand} onChange={set("brand")}>
                  <option value="">— Select brand —</option>
                  {BRANDS.map((x) => <option key={x}>{x}</option>)}
                </select>
              </label>
              <label>Machine serial number *<input className="gt-input" value={form.serial} onChange={set("serial")} placeholder="On the machine's label" autoComplete="off" /></label>
            </div>
            <div className="gt-field">Device fitted? *
              <div className="gt-seg is-two">
                <button type="button" className={form.has_device === "yes" ? "is-on" : ""} onClick={() => setForm((f) => ({ ...f, has_device: "yes" }))}>✅ Yes</button>
                <button type="button" className={form.has_device === "no" ? "is-on" : ""} onClick={() => setForm((f) => ({ ...f, has_device: "no", vendor: "", vendor_device_id: "", connectivity: "", sim_number: "" }))}>✖️ No</button>
              </div>
            </div>
            {withDevice && (<div className="gt-sub gt-rise">
              <div className="gt-row">
                <label>Which device? *
                  <select className="gt-input" value={form.vendor} onChange={set("vendor")}>
                    <option value="">— Select device —</option>
                    {DEVICES.map((x) => <option key={x}>{x}</option>)}
                  </select>
                </label>
                <label>Vendor device ID *<input className="gt-input" value={form.vendor_device_id} onChange={set("vendor_device_id")} placeholder="e.g. snackitvv00002" autoComplete="off" /></label>
              </div>
              <div className="gt-field">Connection *
                <div className="gt-seg is-two">
                  <button type="button" className={form.connectivity === "sim" ? "is-on" : ""} onClick={() => setForm((f) => ({ ...f, connectivity: "sim" }))}>📶 SIM</button>
                  <button type="button" className={form.connectivity === "wifi" ? "is-on" : ""} onClick={() => setForm((f) => ({ ...f, connectivity: "wifi", sim_number: "" }))}>🛜 Wi-Fi</button>
                </div>
              </div>
              {form.connectivity === "sim" && <label className="gt-rise">SIM number *<input className="gt-input" inputMode="numeric" value={form.sim_number} onChange={set("sim_number")} placeholder="Number printed on the SIM / mobile number" /></label>}
            </div>)}
            <label>{inward ? "Coming from which company? *" : "Going to which company? *"}<input className="gt-input" list="gt-parties" value={form.company} onChange={set("company")} placeholder="Company / client" /></label>
            <label>Vehicle no. *<input className="gt-input" value={form.vehicle} onChange={set("vehicle")} placeholder="KA 01 AB 1234" autoComplete="off" /></label>
          </>) : (<>
            {asset === "device" && <label className="gt-rise">Which device? *
              <select className="gt-input is-big" value={form.device_name} onChange={set("device_name")}>
                <option value="">— Select device —</option>
                {DEVICES.map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>}
            {asset === "sim" && <label className="gt-rise">SIM number *<input className="gt-input is-big" inputMode="numeric" value={form.sim_number} onChange={set("sim_number")} placeholder="Number printed on the SIM / mobile number" autoFocus /></label>}
            {asset === "part" && <label className="gt-rise">Which machine part? *<input className="gt-input is-big" value={form.device_name} onChange={set("device_name")} placeholder="e.g. coil motor, glass door, PCB, cooling unit" autoFocus /></label>}
            {asset === "other" && <label className="gt-rise">What is it? *<input className="gt-input is-big" value={form.device_name} onChange={set("device_name")} placeholder="Name of the item" autoFocus /></label>}
            {(asset === "device" || asset === "part") && <label>Serial number (optional)<input className="gt-input" value={form.serial} onChange={set("serial")} placeholder="On the label" autoComplete="off" /></label>}
            <label>{inward ? "Coming from which location? *" : "Going to which location? *"}<input className="gt-input" list="gt-parties" value={form.company} onChange={set("company")} placeholder="Location / DC / office / company" /></label>
          </>)}
          <datalist id="gt-parties">{(today?.parties || []).map((p) => <option key={p} value={p} />)}</datalist>
          <div className="gt-row">
            <label>{inward ? `Who is bringing it?${machine ? "" : " *"}` : `Who is taking it?${machine ? "" : " *"}`}<input className="gt-input" value={form.person} onChange={set("person")} placeholder="Person's name" /></label>
            <label>Mobile number<input className="gt-input" inputMode="numeric" value={form.person_phone} onChange={set("person_phone")} placeholder="10-digit mobile" maxLength={14} /></label>
          </div>
          <div className="gt-field">{inward ? "Received by" : "Sent by"}<NamePicker people={byName(today?.staff)} value={handler} onChange={setHandler} /></div>
          <label>Notes<input className="gt-input" value={form.notes} onChange={set("notes")} placeholder="Damage, missing parts, anything to note" /></label>
        </div>
        <div className="gt-confirm">
          {inward ? <Camera facing="environment" photo={photos[0]} onPhoto={(p) => setPhotos([p, ""])} label="Invoice / DC photo *" key={`cam-inv-${asset}`} /> : <>
          <Camera facing="environment" photo={photos[0]} onPhoto={(p) => setPhotos((list) => [p, list[1]])} label={`${ASSET_NAME[asset]} photo *`} key={`cam-${asset}`} />
          {photos[0] && <Camera facing="environment" photo={photos[1]} onPhoto={(p) => setPhotos((list) => [list[0], p])} label={machine ? "Serial label / DC photo (optional)" : "Second photo (optional)"} key={`cam2-${asset}`} />}
          </>}
          {error && <div className="gt-error">{error}</div>}
          <button type="button" className={`gt-btn is-big ${inward ? "is-in" : "is-out"}`} disabled={!ok || busy} onClick={save}>{busy ? "Saving…" : `✅ Done · Save ${inward ? "inward" : "outward"}`}</button>
          {!ok && <p className="gt-hint">Needed: {need.join(", ")}.</p>}
        </div>
      </div>
    </section>
  );
}

/* ---------- Home: five boxes on two pages, swipe between them ---------- */
function Home({ today, go }) {
  const track = useRef(null);
  const [page, setPage] = useState(0);
  const tiles = [
    [["attendance", "🕘", "Attendance", "Employees, helpers, security & ops", today && `${today.present} inside now · ${today.came} came today`],
      ["visitors", "🪪", "Visitors", "Visitors, vendors, samples, delivery", today && `${today.visitors_inside.length} inside now`],
      ["stock", "📦", "Stock In / Out", "Goods coming in or going out", today && `Today: ${today.stock_in} in · ${today.stock_out} out`]],
    [["returns", "↩️", "Returns In / Out", "Goods coming back or sent back", today && `Today: ${today.return_in || 0} in · ${today.return_out || 0} out`],
      ["machines", "🗄️", "Assets In / Out", "Machines, devices, SIMs, parts", today && `Today: ${today.machine_in || 0} in · ${today.machine_out || 0} out`]],
  ];
  const to = (n) => track.current?.scrollTo({ left: n * track.current.clientWidth, behavior: "smooth" });
  const onScroll = () => { const el = track.current; if (el) setPage(Math.round(el.scrollLeft / el.clientWidth)); };
  return (
    <section className="gt-home-wrap">
      <div className="gt-pages" ref={track} onScroll={onScroll}>
        {tiles.map((list, n) => (
          <div key={n} className={`gt-home${list.length === 2 ? " is-two" : ""}`}>
            {list.map(([key, icon, title, line, stat], i) => (
              <button key={key} type="button" className="gt-tile" style={{ animationDelay: `${i * 70}ms` }} onClick={() => go(key)}>
                <span className="gt-tile-icon">{icon}</span><b>{title}</b><small>{line}</small><em>{stat || "…"}</em>
              </button>
            ))}
          </div>
        ))}
      </div>
      <button type="button" className={`gt-page-arrow is-left${page === 0 ? " is-hidden" : ""}`} onClick={() => to(0)} aria-label="Previous">‹</button>
      <button type="button" className={`gt-page-arrow is-right${page === 1 ? " is-hidden" : ""}`} onClick={() => to(1)} aria-label="More">›</button>
      <div className="gt-dots">
        {tiles.map((_, n) => <button key={n} type="button" className={page === n ? "is-on" : ""} onClick={() => to(n)} aria-label={`Page ${n + 1}`} />)}
        <span>{page === 0 ? "Swipe for Returns & Assets →" : "← Swipe back"}</span>
      </div>
    </section>
  );
}

function Tablet({ tabletKey, onBadKey }) {
  const api = useRef(axios.create({ baseURL: API.defaults.baseURL, timeout: 60000, headers: { "X-Gate-Key": tabletKey } })).current;
  const awake = useScreenAwake();
  const [kiosk, setKiosk] = useState(() => localStorage.getItem(KIOSK) === "1");
  const [pinStep, setPinStep] = useState(null); // "new" | "again" | "unlock"
  const [firstPin, setFirstPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState("");
  const lostFull = useKioskGuards(kiosk);
  const kioskOn = (on) => { setKiosk(on); localStorage.setItem(KIOSK, on ? "1" : "0"); if (on) goFull(); else leaveFull(); };
  const closePin = () => { setPinStep(null); setFirstPin(""); setPinError(""); };
  const startKiosk = () => {
    if (today?.kiosk_pin) { kioskOn(true); return; }
    setPinError("");
    setPinStep("new");
  };
  const pinEntered = async (pin) => {
    setPinError("");
    if (pinStep === "new") { setFirstPin(pin); setPinStep("again"); return; }
    if (pinStep === "again") {
      if (pin !== firstPin) { setPinError("The two PINs are not the same. Make the PIN again."); setFirstPin(""); setPinStep("new"); return; }
      goFull(); // straight from the tap, so the browser allows full screen
      setPinBusy(true);
      try { await api.post("/gate/kiosk/pin", { pin }); setToday((t) => ({ ...t, kiosk_pin: true })); closePin(); kioskOn(true); } catch (err) { leaveFull(); setPinError(err.response?.data?.error || "Could not save the PIN. Check the internet."); } finally { setPinBusy(false); }
      return;
    }
    setPinBusy(true);
    try {
      const { data } = await api.post("/gate/kiosk/check", { pin });
      if (data.ok) { closePin(); kioskOn(false); } else setPinError("Wrong PIN.");
    } catch (err) { setPinError(err.response?.data?.error || "Could not check the PIN. Check the internet."); } finally { setPinBusy(false); }
  };
  const [screen, setScreen] = useState("home");
  const [today, setToday] = useState(null);
  const [done, setDone] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/gate/today");
      setToday(data);
      setError("");
    } catch (err) {
      if (err.response?.status === 401) onBadKey();
      else setError("No connection to the server. Retrying…");
    }
  }, [api, onBadKey]);
  // Always live: fresh data every 5 seconds. At night (12–7 am) the database is let sleep: every
  // 15 minutes, unless someone touched the tablet in the last 10 minutes.
  useEffect(() => {
    load();
    let touched = Date.now();
    const touch = () => { touched = Date.now(); };
    window.addEventListener("pointerdown", touch);
    let last = Date.now();
    const t = setInterval(() => {
      if (document.hidden) return;
      const hour = Number(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }));
      const night = hour < 7 && Date.now() - touched > 10 * 60000;
      if (Date.now() - last < (night ? 15 * 60000 : 4500)) return;
      last = Date.now();
      load();
    }, 5000);
    return () => { clearInterval(t); window.removeEventListener("pointerdown", touch); };
  }, [load]);
  // A new version of the app loads only on the home screen, never in the middle of an entry.
  useEffect(() => {
    window.__holdReload = () => Boolean(done) || screen !== "home" || Boolean(pinStep);
    return () => { delete window.__holdReload; };
  }, [done, screen, pinStep]);
  // The PIN was removed from the dashboard: the tablet leaves kiosk mode.
  useEffect(() => { if (kiosk && today && !today.kiosk_pin) kioskOn(false); }, [kiosk, today]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back home a few seconds after a saved entry.
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => { setDone(null); setScreen("home"); }, done.quote ? 7000 : 5000); return () => clearTimeout(t); }, [done]);
  const finish = (info) => { setDone(info); load(); };
  const home = () => { setDone(null); setScreen("home"); load(); };

  return (
    <div className="gt-shell">
      <Header onHome={home} awake={awake} kiosk={kiosk} onKiosk={startKiosk} onUnlock={() => { setPinError(""); setPinStep("unlock"); }} />
      {kiosk && lostFull && !pinStep && <button type="button" className="gt-refull" onClick={goFull}><span>🔒</span><b>Kiosk mode</b><small>Tap anywhere to continue</small></button>}
      {pinStep && <PinPad
        title={pinStep === "unlock" ? "Leave kiosk mode" : pinStep === "new" ? "Make a kiosk PIN" : "Enter the PIN again"}
        line={pinStep === "unlock" ? "Enter the kiosk PIN." : pinStep === "new" ? "4 to 6 digits. Only this PIN takes the tablet out of kiosk mode. Keep it with the manager." : "To be sure it is right."}
        busy={pinBusy} error={pinError} onDone={pinEntered} onCancel={closePin} key={pinStep} />}
      <main className="gt-main">
        {error && <div className="gt-error is-top">{error}</div>}
        {done ? (
          <section className="gt-done" onClick={home}>
            {done.photo && <img src={done.photo} alt="" />}
            <div className="gt-done-tick">✓</div>
            <h2>{done.title}</h2>
            <p>{done.line}</p>
            {done.quote && <blockquote className="gt-quote">“{done.quote}”</blockquote>}
            <small>Tap anywhere to go back</small>
          </section>
        ) : screen === "home" ? <Home today={today} go={setScreen} />
        : screen === "attendance" ? <Attendance api={api} today={today} onDone={finish} onBack={home} />
          : screen === "visitors" ? <Visitors api={api} today={today} onDone={finish} onBack={home} reload={load} />
          : screen === "machines" ? <Assets api={api} today={today} onDone={finish} onBack={home} />
          : <Goods api={api} today={today} category={screen === "returns" ? "return" : "stock"} onDone={finish} onBack={home} key={screen} />}
      </main>
    </div>
  );
}

// The key from the private link (/?gate=<key>), kept on this tablet; the address bar is cleaned.
function readKey() {
  const fromLink = new URLSearchParams(window.location.search).get("gate");
  if (fromLink && fromLink.length >= 16) {
    localStorage.setItem(KEY, fromLink);
    window.history.replaceState(null, "", `${window.location.pathname}?gate`);
    return fromLink;
  }
  return localStorage.getItem(KEY) || "";
}

export default function GateApp() {
  useBrandFont();
  const [tabletKey, setTabletKey] = useState(readKey);
  const [changed, setChanged] = useState(false);
  const badKey = useCallback(() => { localStorage.removeItem(KEY); setTabletKey(""); setChanged(true); }, []);

  if (!tabletKey) {
    return (
      <div className="nxa-login">
        <div className="nxa-login-card">
          <span className="nxa-mark is-big"><img src="/brand-mark.png" alt="Snackit" /></span>
          <h1><span className="nxa-snackit">Snackit</span> <span className="nxa-rest">Gate Register</span></h1>
          <p>Attendance · Visitors · Stock in &amp; out</p>
          <div className="gt-nokey">{changed
            ? "This tablet link was changed. Open the new tablet link from the dashboard (Gate Register → Tablet link)."
            : "Open this tablet's private link from the dashboard: Gate Register → Tablet link → Copy, then open it on this tablet. No login is needed after that."}</div>
          <small>Powered by Snackit</small>
        </div>
      </div>
    );
  }
  return <Tablet tabletKey={tabletKey} onBadKey={badKey} />;
}
