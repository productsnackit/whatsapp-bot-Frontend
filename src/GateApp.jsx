import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import "./styles.css";

/* The gate tablet (/?gate), in place of the paper registers: Attendance, Visitors, Stock inward /
   outward, each with a photo. Log in once with an account that has "Gate register (tablet)" in
   Employees & access; the tablet stays logged in. Entries are seen in the dashboard (Gate Register).
   Server: gateRegister.js. */

const API = axios.create({ baseURL: "https://whatsapp-bot-backend-b3nb.onrender.com", timeout: 60000 });
const KEY = "gateToken";
const PURPOSES = ["Meeting", "Interview", "Delivery", "Service / Repair", "Vendor", "Other"];
const UNITS = ["pcs", "boxes", "cases", "crates", "bags", "kg", "litres"];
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

function Header({ name, onHome, onLogout, title }) {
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
      <div className="gt-bar-user">{name && <span>{name}</span>}<button type="button" onClick={onLogout}>Log out</button></div>
    </header>
  );
}

/* ---------- Attendance ---------- */
function Attendance({ api, today, onDone, onBack }) {
  const [find, setFind] = useState("");
  const [person, setPerson] = useState(null);
  const [photo, setPhoto] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const staff = (today?.staff || []).filter((s) => !find.trim() || s.name.toLowerCase().includes(find.trim().toLowerCase()));
  const next = person?.last?.kind === "in" ? "out" : "in";

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/gate/attendance", { staff_id: person.id, photo, kind: next });
      onDone({ title: `${data.kind === "in" ? greeting() : "Goodbye"}, ${data.name.split(" ")[0]}!`, line: `Marked ${data.kind.toUpperCase()} at ${time(data.at)}`, photo });
    } catch (err) {
      setError(err.response?.data?.error || "Could not save. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!person) {
    return (
      <section className="gt-screen">
        <div className="gt-screen-head"><button type="button" className="gt-back" onClick={onBack}>‹ Back</button><h2>Attendance</h2><span className="gt-sub">Tap your name</span></div>
        <input className="gt-input gt-find" placeholder="🔍 Search your name" value={find} onChange={(e) => setFind(e.target.value)} />
        {!today?.staff?.length ? <p className="gt-empty">No staff added yet. Add the staff list in the dashboard: Gate Register → Staff.</p> : (
          <div className="gt-names">
            {staff.map((s) => (
              <button key={s.id} type="button" className={`gt-name is-${s.last?.kind || "none"}`} onClick={() => { setPerson(s); setPhoto(""); setError(""); }}>
                <span className="gt-avatar">{s.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                <b>{s.name}</b>
                {s.role && <small>{s.role}</small>}
                <em>{s.last?.kind === "in" ? `IN since ${time(s.last.at)}` : s.last?.kind === "out" ? `OUT at ${time(s.last.at)}` : "Not in yet"}</em>
              </button>
            ))}
          </div>
        )}
      </section>
    );
  }
  return (
    <section className="gt-screen">
      <div className="gt-screen-head"><button type="button" className="gt-back" onClick={() => setPerson(null)}>‹ Names</button><h2>{person.name}</h2><span className={`gt-chip is-${next}`}>Marking {next.toUpperCase()}</span></div>
      <div className="gt-two">
        <Camera facing="user" photo={photo} onPhoto={setPhoto} label="Selfie" />
        <div className="gt-confirm">
          <p>{person.last?.kind === "in" ? `You came in at ${time(person.last.at)}.` : person.last?.kind === "out" ? `You went out at ${time(person.last.at)}.` : "First mark today."}</p>
          <p className="gt-hint">Look at the camera and tap <b>Take photo</b>, then confirm.</p>
          {error && <div className="gt-error">{error}</div>}
          <button type="button" className={`gt-btn is-big ${next === "in" ? "is-in" : "is-out"}`} disabled={!photo || busy} onClick={save}>{busy ? "Saving…" : next === "in" ? "✅ Confirm IN" : "👋 Confirm OUT"}</button>
        </div>
      </div>
    </section>
  );
}

/* ---------- Visitors ---------- */
function Visitors({ api, today, onDone, onBack, reload }) {
  const [tab, setTab] = useState("new");
  const empty = { name: "", phone: "", company: "", purpose: "", meet: "", people: 1, vehicle: "", notes: "" };
  const [form, setForm] = useState(empty);
  const [photo, setPhoto] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const inside = today?.visitors_inside || [];
  const ok = form.name.trim() && form.phone.replace(/\D/g, "").length >= 10 && form.purpose && photo;

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/gate/visitors", { ...form, photo });
      onDone({ title: `Welcome, ${data.name.split(" ")[0]}!`, line: `Checked in at ${time(data.in_at)}${data.meet ? ` · to meet ${data.meet}` : ""}`, photo });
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
          <button type="button" className={tab === "new" ? "is-on" : ""} onClick={() => setTab("new")}>New visitor</button>
          <button type="button" className={tab === "inside" ? "is-on" : ""} onClick={() => setTab("inside")}>Inside now ({inside.length})</button>
        </div>
      </div>
      {tab === "inside" ? (
        !inside.length ? <p className="gt-empty">No visitors inside right now.</p> : (
          <div className="gt-visitors">
            {inside.map((v) => (
              <div key={v.id} className="gt-visitor">
                {v.photo ? <img src={v.photo} alt="" /> : <span className="gt-avatar">{v.name[0]}</span>}
                <div><b>{v.name}</b><small>{[v.company, v.purpose, v.meet && `meets ${v.meet}`].filter(Boolean).join(" · ")}</small><em>In at {time(v.in_at)}{v.people > 1 ? ` · ${v.people} people` : ""}{v.vehicle ? ` · ${v.vehicle}` : ""}</em></div>
                <button type="button" className="gt-btn is-out" onClick={() => checkOut(v)}>Check out</button>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="gt-two">
          <div className="gt-form">
            <label>Name *<input className="gt-input" value={form.name} onChange={set("name")} placeholder="Visitor's full name" /></label>
            <label>Phone *<input className="gt-input" inputMode="numeric" value={form.phone} onChange={set("phone")} placeholder="10-digit mobile" maxLength={14} /></label>
            <label>Coming from<input className="gt-input" value={form.company} onChange={set("company")} placeholder="Company / place" /></label>
            <div className="gt-field">Purpose *
              <div className="gt-chips">{PURPOSES.map((p) => <button key={p} type="button" className={form.purpose === p ? "is-on" : ""} onClick={() => setForm((f) => ({ ...f, purpose: p }))}>{p}</button>)}</div>
            </div>
            <label>Whom to meet<input className="gt-input" list="gt-staff" value={form.meet} onChange={set("meet")} placeholder="Person's name" /></label>
            <datalist id="gt-staff">{(today?.staff || []).map((s) => <option key={s.id} value={s.name} />)}</datalist>
            <div className="gt-row">
              <div className="gt-field">People
                <div className="gt-stepper"><button type="button" onClick={() => setForm((f) => ({ ...f, people: Math.max(1, f.people - 1) }))}>−</button><b>{form.people}</b><button type="button" onClick={() => setForm((f) => ({ ...f, people: Math.min(50, f.people + 1) }))}>+</button></div>
              </div>
              <label>Vehicle no.<input className="gt-input" value={form.vehicle} onChange={set("vehicle")} placeholder="KA 01 AB 1234" /></label>
            </div>
          </div>
          <div className="gt-confirm">
            <Camera facing="user" photo={photo} onPhoto={setPhoto} label="Visitor's photo *" />
            {error && <div className="gt-error">{error}</div>}
            <button type="button" className="gt-btn is-big is-in" disabled={!ok || busy} onClick={save}>{busy ? "Saving…" : "✅ Check in"}</button>
            {!ok && <p className="gt-hint">Name, phone, purpose and photo are needed.</p>}
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------- Stock inward / outward ---------- */
function Stock({ api, today, direction, onDone, onBack }) {
  const inward = direction === "in";
  const [form, setForm] = useState({ party: "", vehicle: "", driver: "", doc_no: "", staff: "", notes: "" });
  const [items, setItems] = useState([{ item: "", qty: "", unit: "boxes" }]);
  const [photos, setPhotos] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setItem = (i, key, value) => setItems((list) => list.map((row, j) => (j === i ? { ...row, [key]: value } : row)));
  const goodItems = items.filter((i) => i.item.trim() && Number(i.qty) > 0);
  const ok = form.party.trim() && goodItems.length && photos[0];

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/gate/stock", { direction, ...form, items: goodItems, photos: photos.filter(Boolean) });
      onDone({ title: inward ? "Stock inward saved" : "Stock outward saved", line: `${data.party} · ${goodItems.length} item${goodItems.length === 1 ? "" : "s"} · ${time(data.at)}`, photo: photos[0] });
    } catch (err) {
      setError(err.response?.data?.error || "Could not save. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="gt-screen">
      <div className="gt-screen-head"><button type="button" className="gt-back" onClick={onBack}>‹ Back</button><h2>{inward ? "Stock Inward" : "Stock Outward"}</h2><span className={`gt-chip is-${inward ? "in" : "out"}`}>{inward ? "Coming in" : "Going out"}</span></div>
      <div className="gt-two">
        <div className="gt-form">
          <label>{inward ? "From (supplier / party) *" : "To (party / location) *"}<input className="gt-input" value={form.party} onChange={set("party")} placeholder={inward ? "Who sent it" : "Where it is going"} /></label>
          <div className="gt-row">
            <label>Vehicle no.<input className="gt-input" value={form.vehicle} onChange={set("vehicle")} placeholder="KA 01 AB 1234" /></label>
            <label>Driver<input className="gt-input" value={form.driver} onChange={set("driver")} placeholder="Driver's name" /></label>
          </div>
          <label>Invoice / DC no.<input className="gt-input" value={form.doc_no} onChange={set("doc_no")} placeholder="On the bill or challan" /></label>
          <div className="gt-field">Items *
            <div className="gt-items">
              {items.map((row, i) => (
                <div key={i} className="gt-item">
                  <input className="gt-input" value={row.item} onChange={(e) => setItem(i, "item", e.target.value)} placeholder="Item" />
                  <input className="gt-input is-qty" inputMode="decimal" value={row.qty} onChange={(e) => setItem(i, "qty", e.target.value.replace(/[^\d.]/g, ""))} placeholder="Qty" />
                  <select className="gt-input is-unit" value={row.unit} onChange={(e) => setItem(i, "unit", e.target.value)}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select>
                  {items.length > 1 && <button type="button" className="gt-x" onClick={() => setItems((list) => list.filter((_, j) => j !== i))} aria-label="Remove item">×</button>}
                </div>
              ))}
              <button type="button" className="gt-btn is-ghost" onClick={() => setItems((list) => [...list, { item: "", qty: "", unit: list[list.length - 1]?.unit || "boxes" }])}>+ Add item</button>
            </div>
          </div>
          <label>{inward ? "Received by" : "Sent by"}<select className="gt-input" value={form.staff} onChange={set("staff")}><option value="">Choose</option>{(today?.staff || []).map((s) => <option key={s.id}>{s.name}</option>)}</select></label>
          <label>Notes<input className="gt-input" value={form.notes} onChange={set("notes")} placeholder="Damage, shortage, anything to note" /></label>
        </div>
        <div className="gt-confirm">
          <Camera facing="environment" photo={photos[0]} onPhoto={(p) => setPhotos((list) => [p, list[1]])} label="Goods photo *" />
          {photos[0] && <Camera facing="environment" photo={photos[1]} onPhoto={(p) => setPhotos((list) => [list[0], p])} label="Invoice / DC photo (optional)" />}
          {error && <div className="gt-error">{error}</div>}
          <button type="button" className={`gt-btn is-big ${inward ? "is-in" : "is-out"}`} disabled={!ok || busy} onClick={save}>{busy ? "Saving…" : inward ? "✅ Save inward" : "✅ Save outward"}</button>
          {!ok && <p className="gt-hint">{inward ? "From" : "To"}, at least one item with quantity, and the goods photo are needed.</p>}
        </div>
      </div>
    </section>
  );
}

function Tablet({ token, name, onLogout }) {
  const api = useRef(axios.create({ baseURL: API.defaults.baseURL, timeout: 60000, headers: { Authorization: `Bearer ${token}` } })).current;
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
      if (err.response?.status === 401 || err.response?.status === 403) onLogout();
      else setError("No connection to the server. Retrying…");
    }
  }, [api, onLogout]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 60000); return () => clearInterval(t); }, [load]);
  // Back home a few seconds after a saved entry.
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => { setDone(null); setScreen("home"); }, 5000); return () => clearTimeout(t); }, [done]);
  const finish = (info) => { setDone(info); load(); };
  const home = () => { setDone(null); setScreen("home"); load(); };

  return (
    <div className="gt-shell">
      <Header name={name} onHome={home} onLogout={() => { if (window.confirm("Log out of this tablet?")) onLogout(); }} />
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
              <span className="gt-tile-icon">🪪</span><b>Visitors</b><small>Check in with a photo · check out</small>
              <em>{today ? `${today.visitors_inside.length} inside now` : "…"}</em>
            </button>
            <button type="button" className="gt-tile" onClick={() => setScreen("stock")}>
              <span className="gt-tile-icon">📦</span><b>Stock In / Out</b><small>Goods coming in or going out</small>
              <em>{today ? `Today: ${today.stock_in} in · ${today.stock_out} out` : "…"}</em>
            </button>
          </section>
        ) : screen === "stock" ? (
          <section className="gt-screen">
            <div className="gt-screen-head"><button type="button" className="gt-back" onClick={home}>‹ Back</button><h2>Stock</h2></div>
            <div className="gt-home is-two">
              <button type="button" className="gt-tile is-in" onClick={() => setScreen("stock-in")}><span className="gt-tile-icon">⬇️</span><b>Stock Inward</b><small>Goods coming in</small></button>
              <button type="button" className="gt-tile is-out" onClick={() => setScreen("stock-out")}><span className="gt-tile-icon">⬆️</span><b>Stock Outward</b><small>Goods going out</small></button>
            </div>
          </section>
        ) : screen === "attendance" ? <Attendance api={api} today={today} onDone={finish} onBack={home} />
          : screen === "visitors" ? <Visitors api={api} today={today} onDone={finish} onBack={home} reload={load} />
          : <Stock api={api} today={today} direction={screen === "stock-in" ? "in" : "out"} onDone={finish} onBack={() => setScreen("stock")} />}
      </main>
    </div>
  );
}

export default function GateApp() {
  useBrandFont();
  const [token, setToken] = useState(() => localStorage.getItem(KEY) || "");
  const [name, setName] = useState(() => localStorage.getItem(`${KEY}Name`) || "");
  const [form, setForm] = useState({ username: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const login = async (event) => {
    event.preventDefault();
    if (busy || !form.username.trim() || !form.password) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await API.post("/login", { username: form.username.trim(), password: form.password });
      if (!data.isAdmin && !(data.pages || []).includes("gate")) {
        API.post("/logout", {}, { headers: { Authorization: `Bearer ${data.token}` } }).catch(() => {});
        setError("This login doesn't have the Gate register.");
        return;
      }
      localStorage.setItem(KEY, data.token);
      localStorage.setItem(`${KEY}Name`, data.name || data.username || "");
      setName(data.name || data.username || "");
      setToken(data.token);
    } catch (err) {
      setError(err.response?.status === 401 ? "Wrong username or password" : "Login failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  const logout = useCallback(() => {
    const old = localStorage.getItem(KEY);
    if (old) API.post("/logout", {}, { headers: { Authorization: `Bearer ${old}` } }).catch(() => {});
    localStorage.removeItem(KEY);
    localStorage.removeItem(`${KEY}Name`);
    setToken("");
  }, []);

  if (!token) {
    return (
      <div className="nxa-login">
        <form className="nxa-login-card" onSubmit={login}>
          <span className="nxa-mark is-big"><img src="/brand-mark.png" alt="Snackit" /></span>
          <h1><span className="nxa-snackit">Snackit</span> <span className="nxa-rest">Gate Register</span></h1>
          <p>Attendance · Visitors · Stock in &amp; out</p>
          <input placeholder="Username" autoComplete="username" value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} />
          <input placeholder="Password" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
          {error && <div className="nxa-error">{error}</div>}
          <button type="submit" disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
          <small>Log in once · the tablet stays logged in</small>
        </form>
      </div>
    );
  }
  return <Tablet token={token} name={name} onLogout={logout} />;
}
