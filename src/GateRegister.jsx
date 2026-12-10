import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";

/* Gate Register in the dashboard: what the gate tablet (/?gate) recorded.
   Attendance (with hours), Visitors, Stock inward / outward, and the Staff list the tablet shows.
   Server: gateRegister.js. Photos are kept 90 days. */

const API = axios.create({ baseURL: "https://whatsapp-bot-backend-b3nb.onrender.com" });
const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dayLabel = (d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const time = (at) => (at ? new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "—");
const when = (at) => (at ? new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—");
const dayOf = (at) => new Date(new Date(at).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const hoursText = (ms) => { if (!ms) return "—"; const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
const PRESETS = [["today", "Today"], ["7d", "Last 7 days"], ["month", "This month"], ["last", "Last month"]];

function rangeFor(preset) {
  const t = istToday();
  if (preset === "today") return { from: t, to: t };
  if (preset === "month") return { from: `${t.slice(0, 7)}-01`, to: t };
  if (preset === "last") { const first = `${t.slice(0, 7)}-01`; const end = addDays(first, -1); return { from: `${end.slice(0, 7)}-01`, to: end }; }
  return { from: addDays(t, -6), to: t };
}

function downloadCsv(name, rows) {
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function Thumb({ src, onOpen, label }) {
  if (!src) return <span className="gr-nophoto" title="Photo deleted after 90 days, or not taken">—</span>;
  return <button type="button" className="gr-thumb" onClick={() => onOpen(src)} title={label}><img src={src} alt={label} loading="lazy" /></button>;
}

// One staff member's day: first IN, last OUT, hours (IN → OUT pairs).
function daysOf(marks, today) {
  const map = new Map();
  for (const m of marks) {
    // Employees by their id; helpers and security together per day (no names, the selfies show who).
    const who = m.staff_id ? `s${m.staff_id}` : `role:${m.role}`;
    const key = `${m.day}|${who}`;
    if (!map.has(key)) map.set(key, { key, who, day: m.day, staff_id: m.staff_id, role: m.role, name: m.role ? `${ROLE_LABEL[m.role] || m.role} (by selfie)` : m.name, marks: [] });
    map.get(key).marks.push(m);
  }
  return [...map.values()].map((d) => {
    if (d.role) {
      const ins = d.marks.filter((m) => m.kind === "in");
      const outs = d.marks.filter((m) => m.kind === "out");
      return { ...d, crew: true, ms: 0, inside: false, noOut: false, firstIn: ins[0]?.at, lastOut: outs[outs.length - 1]?.at, ins: ins.length, outs: outs.length };
    }
    let ms = 0;
    let open = null;
    for (const m of d.marks) {
      if (m.kind === "in") open = open || new Date(m.at).getTime();
      else if (open) { ms += new Date(m.at).getTime() - open; open = null; }
    }
    const inside = open && d.day === today;
    if (inside) ms += Date.now() - open;
    const ins = d.marks.filter((m) => m.kind === "in");
    const outs = d.marks.filter((m) => m.kind === "out");
    return { ...d, ms, inside, noOut: open && !inside, firstIn: ins[0]?.at, lastOut: outs[outs.length - 1]?.at };
  }).sort((a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name));
}

const KIND_LABEL = { visitor: "Visitor", vendor: "Vendor", samples: "Samples", delivery: "Delivery person" };
const ROLE_LABEL = { helper: "Helper", security: "Security" };
const ASSET_LABEL = { machine: "🗄️ Machine", device: "💻 Device", sim: "📶 SIM", part: "🔧 Machine part", other: "📦 Other" };
const SUB_LABEL = { regular: "Regular stock", expired: "Expired" };
const money = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function GateRegister({ token }) {
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [tab, setTab] = useState("attendance");
  const [preset, setPreset] = useState("7d");
  const [range, setRange] = useState(() => rangeFor("7d"));
  const [data, setData] = useState({ marks: [], staff: [], visitors: [], stock: [], machines: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState("");
  const [find, setFind] = useState("");
  const [stockDir, setStockDir] = useState("all");
  const [visitorKind, setVisitorKind] = useState("all");
  const [newStaff, setNewStaff] = useState({ name: "", role: "", phone: "" });
  const [tabletKey, setTabletKey] = useState("");
  const [copied, setCopied] = useState(false);
  const today = istToday();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = { from: range.from, to: range.to };
      const [att, vis, stock, machines] = await Promise.all([
        API.get("/gate/attendance", { headers, params }),
        API.get("/gate/visitors", { headers, params }),
        API.get("/gate/stock", { headers, params }),
        API.get("/gate/machines", { headers, params }).catch(() => ({ data: { entries: [] } })),
      ]);
      setData({ marks: att.data.marks, staff: att.data.staff, visitors: vis.data.visitors, stock: stock.data.entries, machines: machines.data.entries });
    } catch (err) {
      setError(err.response?.data?.error || "Could not load the gate register");
    } finally {
      setLoading(false);
    }
  }, [headers, range]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { API.get("/gate/tablet-key", { headers }).then(({ data }) => setTabletKey(data.key)).catch(() => {}); }, [headers]);
  const [kioskPin, setKioskPin] = useState(false);
  useEffect(() => { API.get("/gate/kiosk", { headers }).then(({ data }) => setKioskPin(data.pin)).catch(() => {}); }, [headers]);
  const unlockKiosk = async () => {
    if (!window.confirm("Remove the kiosk PIN? The tablet leaves kiosk mode within a minute, and a new PIN is made the next time kiosk mode is turned on.")) return;
    try { await API.delete("/gate/kiosk/pin", { headers }); setKioskPin(false); } catch (err) { setError(err.response?.data?.error || "Could not remove the PIN"); }
  };
  const tabletLink = tabletKey ? `${window.location.origin}/?gate=${tabletKey}` : "";
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(tabletLink); } catch { window.prompt("Copy this link", tabletLink); }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const newLink = async () => {
    if (!window.confirm("Make a new tablet link? The old link stops working at once, so the tablet must open the new one.")) return;
    try { const { data } = await API.post("/gate/tablet-key", {}, { headers }); setTabletKey(data.key); } catch (err) { setError(err.response?.data?.error || "Could not make a new link"); }
  };

  const choose = (p) => { setPreset(p); if (p !== "custom") setRange(rangeFor(p)); };
  const q = find.trim().toLowerCase();
  const days = useMemo(() => daysOf(data.marks, today), [data.marks, today]);
  const shownDays = days.filter((d) => !q || d.name.toLowerCase().includes(q));
  const summary = useMemo(() => {
    const map = new Map();
    for (const d of days) {
      if (d.crew) continue;
      const s = map.get(d.who) || { name: d.name, days: 0, ms: 0, late: 0 };
      s.days += 1; s.ms += d.ms;
      map.set(d.who, s);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [days]);
  const visitors = data.visitors.filter((v) => (visitorKind === "all" || (v.kind || "visitor") === visitorKind) && (!q || `${v.name} ${v.phone || ""} ${v.email || ""} ${v.company || ""} ${v.meet || ""} ${v.purpose || ""}`.toLowerCase().includes(q)));
  const goodsOf = (category) => data.stock.filter((s) => (s.category || "stock") === category && (stockDir === "all" || s.direction === stockDir) && (!q || `${s.party} ${s.driver || ""} ${s.driver_phone || ""} ${s.vehicle || ""} ${s.doc_no || ""} ${(s.items || []).map((i) => i.item).join(" ")}`.toLowerCase().includes(q)));
  const stock = goodsOf(tab === "returns" ? "return" : "stock");
  const machines = data.machines.filter((m) => (stockDir === "all" || m.direction === stockDir) && (!q || `${m.serial || ""} ${m.device_name || ""} ${m.vendor_device_id || ""} ${m.vendor || ""} ${m.company || ""} ${m.sim_number || ""} ${m.person || ""}`.toLowerCase().includes(q)));
  const stockTotals = (dir) => stock.filter((s) => s.direction === dir).reduce((t, s) => ({ n: t.n + 1, cases: t.cases + (s.cases || 0), amount: t.amount + Number(s.amount || 0) }), { n: 0, cases: 0, amount: 0 });
  const inside = data.visitors.filter((v) => !v.out_at);
  const presentNow = data.staff.filter((s) => s.active && s.last?.kind === "in").length;

  const addStaff = async (e) => {
    e.preventDefault();
    if (!newStaff.name.trim()) return;
    try { await API.post("/gate/staff", newStaff, { headers }); setNewStaff({ name: "", role: "", phone: "" }); load(); } catch (err) { setError(err.response?.data?.error || "Could not add"); }
  };
  const editStaff = async (s, changes) => {
    try { await API.patch(`/gate/staff/${s.id}`, changes, { headers }); load(); } catch (err) { setError(err.response?.data?.error || "Could not save"); }
  };
  const exportCsv = () => {
    const tag = `${range.from}_to_${range.to}`;
    if (tab === "attendance") downloadCsv(`attendance_${tag}.csv`, [["Date", "Name", "First IN", "Last OUT", "Hours", "Marks"], ...shownDays.map((d) => [d.day, d.name, time(d.firstIn), d.inside ? "Inside" : d.noOut ? "No OUT" : time(d.lastOut), d.crew ? `${d.ins} IN, ${d.outs} OUT` : hoursText(d.ms), d.marks.map((m) => `${m.kind.toUpperCase()} ${time(m.at)}`).join(" · ")])]);
    if (tab === "visitors") downloadCsv(`visitors_${tag}.csv`, [["Type", "Name", "Phone", "Email", "Company", "Purpose", "Host", "People", "Vehicle", "In", "Out"], ...visitors.map((v) => [KIND_LABEL[v.kind || "visitor"], v.name, v.phone, v.email, v.company, v.purpose, v.meet, v.people, v.vehicle, when(v.in_at), v.out_at ? when(v.out_at) : "Inside"])]);
    if (tab === "machines") downloadCsv(`assets_${tag}.csv`, [["Date & time", "In/Out", "Asset", "Brand", "Device fitted", "Name", "Serial number", "Vendor device ID", "Vendor", "Connection", "SIM number", "Company", "Brought / taken by", "Mobile", "Handled by", "Notes"], ...machines.map((m) => [when(m.at), m.direction === "in" ? "Inward" : "Outward", ({ machine: "Machine", device: "Device", sim: "SIM", part: "Machine part", other: "Other" })[m.asset_type || "machine"], m.brand, m.has_device == null ? "" : m.has_device ? "Yes" : "No", m.device_name, m.serial, m.vendor_device_id, m.vendor, m.connectivity === "sim" ? "SIM" : m.connectivity === "wifi" ? "Wi-Fi" : "", m.sim_number, m.company, m.person, m.person_phone, m.staff, m.notes])]);
    if (tab === "stock" || tab === "returns") downloadCsv(`${tab}_${tag}.csv`, [["Date & time", "In/Out", ...(tab === "returns" ? ["Regular / expired"] : []), "Distributor / company", "Cases", "Amount (Rs)", "Delivery person", "Mobile", "Vehicle", "Invoice / DC", "Items", "Handled by", "Notes"], ...stock.map((s) => [when(s.at), s.direction === "in" ? "Inward" : "Outward", ...(tab === "returns" ? [SUB_LABEL[s.sub] || ""] : []), s.party, s.cases ?? "", s.amount ?? "", s.driver, s.driver_phone, s.vehicle, s.doc_no, (s.items || []).map((i) => `${i.item} ${i.qty} ${i.unit}`).join("; "), s.staff, s.notes])]);
  };

  return (
    <div className="gr-page">
      <div className="gr-top">
        <div className="gr-stats">
          <div><b>{presentNow}</b><span>staff inside now</span></div>
          <div><b>{inside.length}</b><span>visitors inside</span></div>
          <div><b>{data.stock.filter((s) => (s.category || "stock") === "stock" && s.direction === "in").length}</b><span>stock inward</span></div>
          <div><b>{data.stock.filter((s) => (s.category || "stock") === "stock" && s.direction === "out").length}</b><span>stock outward</span></div>
          <div><b>{data.stock.filter((s) => s.category === "return").length}</b><span>returns</span></div>
          <div><b>{data.machines.length}</b><span>assets in / out</span></div>
        </div>
      </div>

      {tabletLink && <div className="gr-card gr-link">
        <div><b>📱 Tablet link</b><small>Open this once on the gate tablet: it goes straight in, no login. Keep it private: anyone with it can make entries (not see the history).</small></div>
        <code>{tabletLink}</code>
        <div className="gr-link-actions">
          <button type="button" className="is-main" onClick={copyLink}>{copied ? "✓ Copied" : "Copy link"}</button>
          <a href={tabletLink} target="_blank" rel="noreferrer">Open</a>
          <button type="button" onClick={newLink}>Make a new link</button>
        </div>
        <div className="gr-kiosk">🖥️ Kiosk mode PIN: {kioskPin ? <><b>set</b> · forgot it? <button type="button" onClick={unlockKiosk}>Remove PIN &amp; unlock the tablet</button></> : <span>not set (made on the tablet when kiosk mode is first turned on)</span>}</div>
      </div>}

      <div className="gr-controls">
        <div className="gr-tabs">
          {[["attendance", "🕘 Attendance"], ["visitors", "🪪 Visitors"], ["stock", "📦 Stock In / Out"], ["returns", "↩️ Returns"], ["machines", "🗄️ Assets"], ["staff", "👥 Staff"]].map(([k, l]) => <button key={k} type="button" className={tab === k ? "is-on" : ""} onClick={() => setTab(k)}>{l}</button>)}
        </div>
        {tab !== "staff" && <div className="gr-range">
          <select value={preset} onChange={(e) => choose(e.target.value)}>{PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}<option value="custom">Custom</option></select>
          {preset === "custom" && <><input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /><span>to</span><input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></>}
          <input className="gr-find" placeholder="Search" value={find} onChange={(e) => setFind(e.target.value)} />
          {tab === "visitors" && <select value={visitorKind} onChange={(e) => setVisitorKind(e.target.value)}><option value="all">All types</option>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
          {["stock", "returns", "machines"].includes(tab) && <select value={stockDir} onChange={(e) => setStockDir(e.target.value)}><option value="all">In & out</option><option value="in">Inward</option><option value="out">Outward</option></select>}
          <button type="button" onClick={exportCsv}>⬇ Excel (CSV)</button>
          <button type="button" onClick={load} disabled={loading}>{loading ? "…" : "⟳"}</button>
        </div>}
      </div>
      {error && <div className="gr-error">{error}</div>}

      {tab === "attendance" && <>
        {summary.length > 0 && <div className="gr-card">
          <h3>Summary · {dayLabel(range.from)} – {dayLabel(range.to)}</h3>
          <div className="gr-table-wrap"><table className="gr-table">
            <thead><tr><th>Name</th><th className="is-num">Days present</th><th className="is-num">Total hours</th><th className="is-num">Average a day</th></tr></thead>
            <tbody>{summary.map((s) => <tr key={s.name}><td><b>{s.name}</b></td><td className="is-num">{s.days}</td><td className="is-num">{hoursText(s.ms)}</td><td className="is-num">{hoursText(s.days ? s.ms / s.days : 0)}</td></tr>)}</tbody>
          </table></div>
        </div>}
        <div className="gr-card">
          <h3>Day by day</h3>
          {!shownDays.length ? <p className="gr-empty">No attendance in these dates. Staff mark IN / OUT on the gate tablet.</p> : (
            <div className="gr-table-wrap"><table className="gr-table">
              <thead><tr><th>Date</th><th>Name</th><th>First IN</th><th>Last OUT</th><th className="is-num">Hours</th><th>Marks (selfies)</th></tr></thead>
              <tbody>{shownDays.map((d) => (
                <tr key={d.key}>
                  <td>{dayLabel(d.day)}</td><td><b>{d.name}</b></td><td>{time(d.firstIn)}</td>
                  <td>{d.inside ? <span className="gr-pill is-in">Inside</span> : d.noOut ? <span className="gr-pill is-warn">No OUT</span> : time(d.lastOut)}</td>
                  <td className="is-num">{d.crew ? <small>{d.ins} IN · {d.outs} OUT</small> : <b>{hoursText(d.ms)}</b>}</td>
                  <td><div className="gr-marks">{d.marks.map((m) => <span key={m.id} className={`gr-mark is-${m.kind}`}><Thumb src={m.photo} onOpen={setPhoto} label={`${m.name} ${m.kind}`} />{m.kind.toUpperCase()} {time(m.at)}</span>)}</div></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      </>}

      {tab === "visitors" && <div className="gr-card">
        <h3>Visitors {inside.length > 0 && <span className="gr-pill is-in">{inside.length} inside now</span>}</h3>
        {!visitors.length ? <p className="gr-empty">No visitors in these dates.</p> : (
          <div className="gr-table-wrap"><table className="gr-table">
            <thead><tr><th>Photo</th><th>Type</th><th>Name</th><th>Phone / email</th><th>Company</th><th>Purpose</th><th>Host</th><th className="is-num">People</th><th>Vehicle</th><th>In</th><th>Out</th></tr></thead>
            <tbody>{visitors.map((v) => (
              <tr key={v.id}>
                <td><Thumb src={v.photo} onOpen={setPhoto} label={v.name} /></td><td><span className={`gr-pill is-kind-${v.kind || "visitor"}`}>{KIND_LABEL[v.kind || "visitor"]}</span></td><td><b>{v.name}</b></td><td>{v.phone || "—"}{v.email && <small className="gr-note">{v.email}</small>}</td><td>{v.company || "—"}</td><td>{v.purpose || "—"}</td><td>{v.meet || "—"}</td>
                <td className="is-num">{v.people}</td><td>{v.vehicle || "—"}</td><td>{when(v.in_at)}</td>
                <td>{v.out_at ? when(v.out_at) : <span className="gr-pill is-in">Inside</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>}

      {(tab === "stock" || tab === "returns") && <div className="gr-card">
        <h3>{tab === "returns" ? "Returns inward / outward" : "Stock inward / outward"} <small>a register only · Live Stock is not changed</small></h3>
        {stock.length > 0 && <div className="gr-totals">{["in", "out"].map((dir) => { const t = stockTotals(dir); return t.n ? <span key={dir} className={dir === "in" ? "is-in" : "is-out"}>{dir === "in" ? "⬇ Inward" : "⬆ Outward"}: <b>{t.n}</b> entries · <b>{t.cases.toLocaleString("en-IN")}</b> cases · <b>{money(t.amount)}</b></span> : null; })}</div>}
        {!stock.length ? <p className="gr-empty">No {tab === "returns" ? "returns" : "stock entries"} in these dates.</p> : (
          <div className="gr-table-wrap"><table className="gr-table">
            <thead><tr><th>Date & time</th><th></th><th>Distributor / company</th><th className="is-num">Cases</th><th className="is-num">Amount</th><th>Delivery person</th><th>Vehicle</th><th>Invoice / DC</th><th>Handled by</th><th>Photos</th></tr></thead>
            <tbody>{stock.map((s) => (
              <tr key={s.id}>
                <td>{when(s.at)}</td>
                <td><span className={`gr-pill ${s.direction === "in" ? "is-in" : "is-out"}`}>{s.direction === "in" ? "⬇ Inward" : "⬆ Outward"}</span>{s.sub && <span className={`gr-pill ${s.sub === "expired" ? "is-warn" : "is-kind-visitor"}`}>{SUB_LABEL[s.sub]}</span>}</td>
                <td><b>{s.party}</b>{s.notes && <small className="gr-note">{s.notes}</small>}</td>
                <td className="is-num"><b>{s.cases ?? "—"}</b>{(s.items || []).length > 0 && <ul className="gr-items">{s.items.map((i, n) => <li key={n}>{i.item} <b>{i.qty} {i.unit}</b></li>)}</ul>}</td>
                <td className="is-num">{s.amount != null ? money(s.amount) : "—"}</td>
                <td>{s.driver || "—"}{s.driver_phone && <small className="gr-note">{s.driver_phone}</small>}</td>
                <td>{s.vehicle || "—"}</td><td>{s.doc_no || "—"}</td><td>{s.staff || "—"}</td>
                <td><div className="gr-marks">{(s.photos || []).length ? s.photos.map((p, n) => <Thumb key={n} src={p} onOpen={setPhoto} label={n ? "Invoice / DC" : "Goods"} />) : <Thumb src="" />}</div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>}

      {tab === "machines" && <div className="gr-card">
        <h3>Assets inward / outward <small>machines, devices and SIMs coming in or going out</small></h3>
        {!machines.length ? <p className="gr-empty">No assets in these dates.</p> : (
          <div className="gr-table-wrap"><table className="gr-table">
            <thead><tr><th>Date & time</th><th></th><th>Asset</th><th>Vendor device ID</th><th>Device</th><th>Connection / SIM</th><th>Company / location</th><th>Brought / taken by</th><th>Handled by</th><th>Photos</th></tr></thead>
            <tbody>{machines.map((m) => (
              <tr key={m.id}>
                <td>{when(m.at)}</td>
                <td><span className={`gr-pill ${m.direction === "in" ? "is-in" : "is-out"}`}>{m.direction === "in" ? "⬇ Inward" : "⬆ Outward"}</span></td>
                <td><span className="gr-pill is-kind-visitor">{ASSET_LABEL[m.asset_type || "machine"]}</span> <b>{m.device_name || [m.brand, m.serial].filter(Boolean).join(" · ") || (m.asset_type === "sim" ? m.sim_number : "")}</b>{m.has_device === false && <small className="gr-note">No device fitted</small>}{m.device_name && m.serial && <small className="gr-note">{m.serial}</small>}{m.notes && <small className="gr-note">{m.notes}</small>}</td>
                <td>{m.vendor_device_id || "—"}</td><td>{m.vendor || "—"}</td>
                <td>{m.connectivity === "sim" || m.asset_type === "sim" ? <>📶 SIM<small className="gr-note">{m.sim_number}</small></> : m.connectivity === "wifi" ? "🛜 Wi-Fi" : "—"}</td>
                <td><b>{m.company || "—"}</b></td>
                <td>{m.person || "—"}{m.person_phone && <small className="gr-note">{m.person_phone}</small>}</td>
                <td>{m.staff || "—"}</td>
                <td><div className="gr-marks">{(m.photos || []).length ? m.photos.map((p, n) => <Thumb key={n} src={p} onOpen={setPhoto} label={n ? "Serial label / DC" : "Machine"} />) : <Thumb src="" />}</div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>}

      {tab === "staff" && <div className="gr-card">
        <h3>Staff list <small>these names show on the tablet for attendance</small></h3>
        <p className="gr-hint">All employees from <b>Employees &amp; access</b> are here by themselves; a new employee appears within a minute, and name / department / phone follow that page. Add others here who mark attendance but don't use the dashboard (security, loaders, drivers).</p>
        <form className="gr-add" onSubmit={addStaff}>
          <input placeholder="Name *" value={newStaff.name} onChange={(e) => setNewStaff((s) => ({ ...s, name: e.target.value }))} />
          <input placeholder="Role / department" value={newStaff.role} onChange={(e) => setNewStaff((s) => ({ ...s, role: e.target.value }))} />
          <input placeholder="Phone" inputMode="numeric" value={newStaff.phone} onChange={(e) => setNewStaff((s) => ({ ...s, phone: e.target.value }))} />
          <button type="submit" disabled={!newStaff.name.trim()}>+ Add other staff</button>
        </form>
        {!data.staff.length ? <p className="gr-empty">No staff yet. Add the people who should mark attendance on the tablet.</p> : (
          <div className="gr-table-wrap"><table className="gr-table">
            <thead><tr><th>Name</th><th>Department / role</th><th>Phone</th><th>From</th><th>Today</th><th></th></tr></thead>
            <tbody>{data.staff.map((s) => (
              <tr key={s.id} className={s.active ? "" : "is-off"}>
                <td><b>{s.name}</b></td><td>{s.role || "—"}</td><td>{s.phone || "—"}</td>
                <td>{s.employee ? <span className="gr-pill is-kind-visitor">Employees</span> : <span className="gr-pill is-kind-vendor">Added here</span>}</td>
                <td>{s.last?.kind === "in" ? <span className="gr-pill is-in">IN since {time(s.last.at)}</span> : s.last?.kind === "out" ? <span className="gr-pill is-out">OUT at {time(s.last.at)}</span> : "—"}</td>
                <td className="gr-actions">
                  {!s.employee && <button type="button" onClick={() => { const name = window.prompt("Name", s.name); if (name === null) return; const role = window.prompt("Role / department", s.role || ""); if (role === null) return; const phone = window.prompt("Phone", s.phone || ""); if (phone === null) return; editStaff(s, { name, role, phone }); }}>Edit</button>}
                  <button type="button" onClick={() => editStaff(s, { active: !s.active })}>{s.active ? "Hide from tablet" : "Show on tablet"}</button>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>}

      {photo && <div className="gr-photo" onClick={() => setPhoto("")}><img src={photo} alt="" /><span>Tap anywhere to close</span></div>}
    </div>
  );
}
