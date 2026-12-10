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
function Camera({ facing: startFacing = "user", photo, onPhoto, label = "Photo" }) {
  const video = useRef(null);
  const stream = useRef(null);
  const fileInput = useRef(null);
  const [facing, setFacing] = useState(startFacing);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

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
      </div>
      <div className="gt-cam-actions">
        {photo ? <button type="button" className="gt-btn is-ghost" onClick={() => onPhoto("")}>↺ Retake</button> : <>
          <button type="button" className="gt-btn is-gold" onClick={take} disabled={!ready}>📸 Take photo</button>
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
    const noLeave = (e) => { e.preventDefault(); e.returnValue = ""; };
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
        {kiosk ? <button type="button" className="gt-kiosk-exit" onClick={onUnlock} aria-label="Leave kiosk mode">🔒</button> : <button type="button" className="gt-kiosk-btn" onClick={onKiosk}>🖥️ Kiosk mode</button>}
        {!kiosk && awake === true && <span className="gt-awake" title="This screen will not go to sleep while the gate app is open">☀️ Screen stays on</span>}
        {!kiosk && awake === false && <span className="gt-awake is-off" title="This browser can't keep the screen on. Open the app in Chrome, or set the tablet's screen timeout to Never.">🌙 Screen may sleep</span>}
        {!kiosk && <span>🔒 Gate tablet</span>}
      </div>
    </header>
  );
}

/* ---------- Attendance: pick your name, selfie, done ---------- */
function Attendance({ api, today, onDone, onBack }) {
  const [personId, setPersonId] = useState("");
  const [photo, setPhoto] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const staff = [...(today?.staff || [])].sort((x, y) => x.name.localeCompare(y.name));
  const person = staff.find((s) => String(s.id) === personId);
  const next = person?.last?.kind === "in" ? "out" : "in";

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/gate/attendance", { staff_id: person.id, photo, kind: next });
      onDone({ title: `${data.kind === "in" ? greeting() : "Goodbye"}, ${data.name.split(" ")[0]}!`, line: data.kind === "in" ? "Checked IN ✅" : "Checked OUT 👋", photo });
    } catch (err) {
      setError(err.response?.data?.error || "Could not save. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="gt-screen">
      <div className="gt-screen-head"><button type="button" className="gt-back" onClick={onBack}>‹ Back</button><h2>Attendance</h2></div>
      {!staff.length ? <p className="gt-empty">No staff added yet. Add the staff list in the dashboard: Gate Register → Staff.</p> : (
        <div className="gt-two">
          <div className="gt-form">
            <div className="gt-step"><span>1</span>Select your name</div>
            <select className="gt-input is-big" value={personId} onChange={(e) => { setPersonId(e.target.value); setError(""); }}>
              <option value="">— Select your name —</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}{s.role ? ` (${s.role})` : ""}</option>)}
            </select>
            {person && <div className={`gt-mark is-${next}`}>{next === "in" ? "You will be checked IN" : "You will be checked OUT"}</div>}
            <div className="gt-step"><span>2</span>Take a selfie</div>
            <p className="gt-hint">Look at the camera and tap <b>Take photo</b>.</p>
            <div className="gt-step"><span>3</span>Done</div>
            {error && <div className="gt-error">{error}</div>}
            <button type="button" className={`gt-btn is-big ${next === "in" ? "is-in" : "is-out"}`} disabled={!person || !photo || busy} onClick={save}>
              {busy ? "Saving…" : !person ? "Select your name first" : !photo ? "Take your selfie" : next === "in" ? "✅ Done · Check IN" : "👋 Done · Check OUT"}
            </button>
          </div>
          <Camera facing="user" photo={photo} onPhoto={setPhoto} label="Selfie" />
        </div>
      )}
    </section>
  );
}

/* ---------- Visitors: visitor / vendor / delivery person ---------- */
const VISITOR_KINDS = [["visitor", "🙋 Visitor"], ["vendor", "🏢 Vendor"], ["delivery", "🛵 Delivery person"]];
const PURPOSES = {
  visitor: ["Meeting", "Interview", "Personal visit", "Other"],
  vendor: ["Supply / stock", "Payment / accounts", "Sales meeting", "Service / repair", "Other"],
  delivery: ["Courier / parcel", "Stock delivery", "Documents", "Food delivery", "Other"],
};
const OTHER_HOST = "__other";

function Visitors({ api, today, onDone, onBack, reload }) {
  const [tab, setTab] = useState("new");
  const [form, setForm] = useState({ kind: "visitor", name: "", phone: "", company: "", purpose: "", meet: "", vehicle: "" });
  const [host, setHost] = useState("");
  const [photo, setPhoto] = useState("");
  const [known, setKnown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const inside = today?.visitors_inside || [];
  const staff = [...(today?.staff || [])].sort((x, y) => x.name.localeCompare(y.name));
  const meet = host === OTHER_HOST ? form.meet : host;
  const digits = form.phone.replace(/\D/g, "");
  const ok = form.name.trim() && digits.length === 10 && form.purpose && photo;

  // A returning visitor: their phone number fills in the rest.
  useEffect(() => {
    if (digits.length !== 10) { setKnown(false); return undefined; }
    let gone = false;
    api.get("/gate/visitors/known", { params: { phone: digits } }).then(({ data }) => {
      if (gone || !data) return;
      setKnown(true);
      setForm((f) => ({ ...f, kind: f.name ? f.kind : data.kind || f.kind, name: f.name || data.name, company: f.company || data.company || "", vehicle: f.vehicle || data.vehicle || "" }));
    }).catch(() => {});
    return () => { gone = true; };
  }, [api, digits]);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/gate/visitors", { ...form, meet, photo });
      const who = VISITOR_KINDS.find(([k]) => k === data.kind)?.[1].split(" ").slice(1).join(" ") || "Visitor";
      onDone({ title: `Welcome, ${data.name.split(" ")[0]}!`, line: `${who} checked in${data.meet ? ` · to meet ${data.meet}` : ""}`, photo });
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

  return (
    <section className="gt-screen">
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
            <label>Who is coming? *
              <select className="gt-input is-big" value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value, purpose: "" }))}>
                {VISITOR_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <div className="gt-row">
              <label>Mobile number *<input className="gt-input" inputMode="numeric" value={form.phone} onChange={set("phone")} placeholder="10-digit mobile" maxLength={14} />{known && <small className="gt-known">✓ Visited before · details filled in</small>}</label>
              <label>Name *<input className="gt-input" value={form.name} onChange={set("name")} placeholder="Full name" /></label>
            </div>
            <label>Company<input className="gt-input" value={form.company} onChange={set("company")} placeholder={form.kind === "delivery" ? "e.g. Blue Dart, Swiggy, distributor" : "Which company"} /></label>
            <label>Purpose of visit *
              <select className="gt-input" value={form.purpose} onChange={set("purpose")}>
                <option value="">— Select purpose —</option>
                {PURPOSES[form.kind].map((p) => <option key={p}>{p}</option>)}
              </select>
            </label>
            <label>Host (whom to meet)
              <select className="gt-input" value={host} onChange={(e) => setHost(e.target.value)}>
                <option value="">— Select person —</option>
                {staff.map((s) => <option key={s.id} value={s.name}>{s.name}{s.role ? ` (${s.role})` : ""}</option>)}
                <option value={OTHER_HOST}>Someone else…</option>
              </select>
            </label>
            {host === OTHER_HOST && <input className="gt-input" value={form.meet} onChange={set("meet")} placeholder="Name of the person" />}
            <label>Vehicle no. (optional)<input className="gt-input" value={form.vehicle} onChange={set("vehicle")} placeholder="KA 01 AB 1234" /></label>
          </div>
          <div className="gt-confirm">
            <Camera facing="user" photo={photo} onPhoto={setPhoto} label="Photo *" />
            {error && <div className="gt-error">{error}</div>}
            <button type="button" className="gt-btn is-big is-in" disabled={!ok || busy} onClick={save}>{busy ? "Saving…" : "✅ Done · Check in"}</button>
            {!ok && <p className="gt-hint">Mobile number, name, purpose and photo are needed.</p>}
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------- Stock inward / outward ---------- */
function Stock({ api, today, onDone, onBack }) {
  const [direction, setDirection] = useState("in");
  const inward = direction === "in";
  const [form, setForm] = useState({ party: "", driver: "", driver_phone: "", cases: "", amount: "", doc_no: "", vehicle: "", staff: "", notes: "" });
  const [photos, setPhotos] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const num = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value.replace(key === "cases" ? /\D/g : /[^\d.]/g, "") }));
  const ok = form.party.trim() && form.driver.trim() && form.driver_phone.replace(/\D/g, "").length === 10 && Number(form.cases) > 0 && Number(form.amount) > 0 && photos[0];

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/gate/stock", { direction, ...form, photos: photos.filter(Boolean) });
      onDone({ title: inward ? "Stock inward saved" : "Stock outward saved", line: `${data.party} · ${data.cases} case${data.cases === 1 ? "" : "s"}${data.amount != null ? ` · ${rupees(data.amount)}` : ""}`, photo: photos[0] });
    } catch (err) {
      setError(err.response?.data?.error || "Could not save. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="gt-screen">
      <div className="gt-screen-head"><button type="button" className="gt-back" onClick={onBack}>‹ Back</button><h2>Stock In / Out</h2></div>
      <div className="gt-two">
        <div className="gt-form">
          <label>Inward or outward? *
            <select className={`gt-input is-big is-dir-${direction}`} value={direction} onChange={(e) => setDirection(e.target.value)}>
              <option value="in">⬇️ Stock Inward (coming in)</option>
              <option value="out">⬆️ Stock Outward (going out)</option>
            </select>
          </label>
          <label>{inward ? "From distributor / company *" : "To distributor / company *"}
            <input className="gt-input" list="gt-parties" value={form.party} onChange={set("party")} placeholder={inward ? "Who sent the goods" : "Where the goods are going"} />
          </label>
          <datalist id="gt-parties">{(today?.parties || []).map((p) => <option key={p} value={p} />)}</datalist>
          <div className="gt-row">
            <label>{inward ? "Delivered by (name) *" : "Taken by (name) *"}<input className="gt-input" value={form.driver} onChange={set("driver")} placeholder="Delivery person's name" /></label>
            <label>Mobile number *<input className="gt-input" inputMode="numeric" value={form.driver_phone} onChange={set("driver_phone")} placeholder="10-digit mobile" maxLength={14} /></label>
          </div>
          <div className="gt-row">
            <label>How many cases? *<input className="gt-input is-num" inputMode="numeric" value={form.cases} onChange={num("cases")} placeholder="0" /></label>
            <label>Amount value (₹) *<input className="gt-input is-num" inputMode="decimal" value={form.amount} onChange={num("amount")} placeholder="₹ as on the invoice" /></label>
          </div>
          <div className="gt-row">
            <label>Invoice / DC no.<input className="gt-input" value={form.doc_no} onChange={set("doc_no")} placeholder="On the bill or challan" /></label>
            <label>Vehicle no.<input className="gt-input" value={form.vehicle} onChange={set("vehicle")} placeholder="KA 01 AB 1234" /></label>
          </div>
          <label>{inward ? "Received by" : "Sent by"}<select className="gt-input" value={form.staff} onChange={set("staff")}><option value="">— Select —</option>{[...(today?.staff || [])].sort((x, y) => x.name.localeCompare(y.name)).map((s) => <option key={s.id}>{s.name}</option>)}</select></label>
          <label>Notes<input className="gt-input" value={form.notes} onChange={set("notes")} placeholder="Damage, shortage, anything to note" /></label>
        </div>
        <div className="gt-confirm">
          <Camera facing="environment" photo={photos[0]} onPhoto={(p) => setPhotos((list) => [p, list[1]])} label="Goods photo *" />
          {photos[0] && <Camera facing="environment" photo={photos[1]} onPhoto={(p) => setPhotos((list) => [list[0], p])} label="Invoice / DC photo (optional)" />}
          {error && <div className="gt-error">{error}</div>}
          <button type="button" className={`gt-btn is-big ${inward ? "is-in" : "is-out"}`} disabled={!ok || busy} onClick={save}>{busy ? "Saving…" : inward ? "✅ Done · Save inward" : "✅ Done · Save outward"}</button>
          {!ok && <p className="gt-hint">Distributor / company, delivery person's name and mobile, cases, amount and the goods photo are needed.</p>}
        </div>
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
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 60000); return () => clearInterval(t); }, [load]);
  // The PIN was removed from the dashboard: the tablet leaves kiosk mode.
  useEffect(() => { if (kiosk && today && !today.kiosk_pin) kioskOn(false); }, [kiosk, today]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back home a few seconds after a saved entry.
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => { setDone(null); setScreen("home"); }, 5000); return () => clearTimeout(t); }, [done]);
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
            <small>Tap anywhere to go back</small>
          </section>
        ) : screen === "home" ? (
          <section className="gt-home">
            <button type="button" className="gt-tile" onClick={() => setScreen("attendance")}>
              <span className="gt-tile-icon">🕘</span><b>Attendance</b><small>Staff IN / OUT with a selfie</small>
              <em>{today ? `${today.present} inside now · ${today.came} came today` : "…"}</em>
            </button>
            <button type="button" className="gt-tile" onClick={() => setScreen("visitors")}>
              <span className="gt-tile-icon">🪪</span><b>Visitors</b><small>Visitors, vendors, delivery · photo</small>
              <em>{today ? `${today.visitors_inside.length} inside now` : "…"}</em>
            </button>
            <button type="button" className="gt-tile" onClick={() => setScreen("stock")}>
              <span className="gt-tile-icon">📦</span><b>Stock In / Out</b><small>Goods coming in or going out</small>
              <em>{today ? `Today: ${today.stock_in} in · ${today.stock_out} out` : "…"}</em>
            </button>
          </section>
        ) : screen === "attendance" ? <Attendance api={api} today={today} onDone={finish} onBack={home} />
          : screen === "visitors" ? <Visitors api={api} today={today} onDone={finish} onBack={home} reload={load} />
          : <Stock api={api} today={today} onDone={finish} onBack={home} />}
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
