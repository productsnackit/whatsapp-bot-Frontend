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
    if (!map.has(key)) map.set(key, { key, who, day: m.day, staff_id: m.staff_id, role: m.role, name: m.staff_id ? m.name : `${ROLE_LABEL[m.role] || m.role} (by selfie)`, marks: [] });
    map.get(key).marks.push(m);
  }
  return [...map.values()].map((d) => {
    if (!d.staff_id) {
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
const ROLE_LABEL = { helper: "Helper", security: "Security", ops: "Office - Ops" };
const ASSET_LABEL = { machine: "🗄️ Machine", device: "💻 Device", sim: "📶 SIM", part: "🔧 Machine part", other: "📦 Other" };
const SUB_LABEL = { regular: "Regular stock", expired: "Expired" };
const num = (n) => Number(n || 0).toLocaleString("en-IN");
const money = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/* An Excel-style sheet: row numbers, grid lines, a fixed header, click a column to sort,
   a total row. cols: [label, value(row) for sorting, show(row) to display, { num, wrap }]. */
function Sheet({ title, note, cols, rows, total, empty }) {
  const [sort, setSort] = useState({ col: -1, dir: 1 });
  const sorted = useMemo(() => {
    if (sort.col < 0) return rows;
    const get = cols[sort.col][1];
    return [...rows].sort((x, y) => {
      const a = get(x); const b = get(y);
      if (a === b) return 0;
      if (a === "" || a == null) return 1;
      if (b === "" || b == null) return -1;
      return (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "en", { numeric: true })) * sort.dir;
    });
  }, [rows, cols, sort]);
  const click = (i) => setSort((s) => (s.col === i ? { col: i, dir: -s.dir } : { col: i, dir: 1 }));
  return (
    <div className="gs-card">
      <div className="gs-head"><h3>{title}</h3><span className="gs-count">{note ? `${note} · ` : ""}{rows.length} row{rows.length === 1 ? "" : "s"}</span></div>
      {!rows.length ? <div className="gs-wrap"><p className="gs-empty">{empty || "Nothing in these dates."}</p></div> : (
        <div className="gs-wrap">
          <table className="gs">
            <thead><tr><th className="gs-rn">#</th>{cols.map(([label, , , o = {}], i) => <th key={label} className={o.num ? "is-num" : ""} onClick={() => click(i)} title="Click to sort">{label}{sort.col === i && <span className="gs-sort">{sort.dir > 0 ? "▲" : "▼"}</span>}</th>)}</tr></thead>
            <tbody>{sorted.map((r, n) => <tr key={r.id ?? r.key ?? n}><td className="gs-rn">{n + 1}</td>{cols.map(([label, get, show, o = {}]) => { const v = show ? show(r) : get(r); return <td key={label} className={`${o.num ? "is-num" : ""}${o.wrap ? " is-wrap" : ""}`}>{v === "" || v == null ? "—" : v}</td>; })}</tr>)}</tbody>
            {total && <tfoot><tr><td className="gs-rn">Σ</td>{cols.map(([label], i) => <td key={label} className={cols[i][3]?.num ? "is-num" : ""}>{total[i] ?? ""}</td>)}</tr></tfoot>}
          </table>
        </div>
      )}
    </div>
  );
}

const dateCell = (at) => (at ? dayLabel(dayOf(at)) : "");
const inOut = (d) => <span className={`gr-pill ${d === "in" ? "is-in" : "is-out"}`}>{d === "in" ? "⬇ Inward" : "⬆ Outward"}</span>;

export default function GateRegister({ token }) {
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [tab, setTab] = useState("summary");
  const [downloading, setDownloading] = useState(false);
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
  const inside = data.visitors.filter((v) => !v.out_at && dayOf(v.in_at) === today); // resets at midnight
  const deptOf = useMemo(() => new Map(data.staff.map((x) => [x.id, x.role || ""])), [data.staff]);
  const summaryRows = useMemo(() => {
    const inRange = (at) => { const d = dayOf(at); return d >= range.from && d <= range.to; };
    const vis = data.visitors.filter((v) => inRange(v.in_at));
    const goods = (cat, dir, sub) => data.stock.filter((x) => (x.category || "stock") === cat && x.direction === dir && (!sub || x.sub === sub));
    const g = (list) => [list.length, list.reduce((t, x) => t + (x.cases || 0), 0), list.reduce((t, x) => t + Number(x.amount || 0), 0)];
    const emp = days.filter((d) => !d.crew && d.role !== "ops");
    const opsDays = days.filter((d) => !d.crew && d.role === "ops");
    const ASSETS = { machine: "Machine", device: "Device", sim: "SIM", part: "Machine part", other: "Other" };
    return [
      ["Attendance", "Employee days present", emp.length, "", ""],
      ["Attendance", "Employee hours (total)", Math.round(emp.reduce((t, d) => t + d.ms, 0) / 36e5), "", ""],
      ["Attendance", "Helpers IN", data.marks.filter((m) => m.role === "helper" && m.kind === "in").length, "", ""],
      ["Attendance", "Security IN", data.marks.filter((m) => m.role === "security" && m.kind === "in").length, "", ""],
      ["Attendance", "Office - Ops days present", opsDays.length, "", ""],
      ["Attendance", "Office - Ops hours (total)", Math.round(opsDays.reduce((t, d) => t + d.ms, 0) / 36e5), "", ""],
      ...Object.entries(KIND_LABEL).map(([k, l]) => ["Visitors", l, vis.filter((v) => (v.kind || "visitor") === k).length, "", ""]),
      ["Visitors", "Still inside now", inside.length, "", ""],
      ["Stock", "Inward", ...g(goods("stock", "in"))],
      ["Stock", "Outward", ...g(goods("stock", "out"))],
      ["Returns", "Inward", ...g(goods("return", "in"))],
      ["Returns", "Outward · Regular stock", ...g(goods("return", "out", "regular"))],
      ["Returns", "Outward · Expired", ...g(goods("return", "out", "expired"))],
      ...Object.entries(ASSETS).flatMap(([k, l]) => ["in", "out"].map((dir) => ["Assets", `${l} · ${dir === "in" ? "Inward" : "Outward"}`, data.machines.filter((m) => (m.asset_type || "machine") === k && m.direction === dir).length, "", ""])),
    ].map((r, i) => Object.assign(r, { key: i }));
  }, [data, days, range, inside.length]);
  const stockTotals = (dir) => stock.filter((s) => s.direction === dir).reduce((t, s) => ({ n: t.n + 1, cases: t.cases + (s.cases || 0), amount: t.amount + Number(s.amount || 0) }), { n: 0, cases: 0, amount: 0 });
  const presentNow = data.staff.filter((s) => s.active && s.last?.kind === "in").length;

  const addStaff = async (e) => {
    e.preventDefault();
    if (!newStaff.name.trim()) return;
    try { await API.post("/gate/staff", newStaff, { headers }); setNewStaff({ name: "", role: "", phone: "", team: newStaff.team }); load(); } catch (err) { setError(err.response?.data?.error || "Could not add"); }
  };
  const editStaff = async (s, changes) => {
    try { await API.patch(`/gate/staff/${s.id}`, changes, { headers }); load(); } catch (err) { setError(err.response?.data?.error || "Could not save"); }
  };
  // The whole register for the chosen dates as one Excel file (a sheet per category).
  const downloadExcel = async () => {
    setDownloading(true);
    setError("");
    try {
      const { data: blob } = await API.get("/gate/export", { headers, params: { from: range.from, to: range.to }, responseType: "blob", timeout: 120000 });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Snackit_Gate_Register_${range.from}_to_${range.to}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch {
      setError("Could not make the Excel file. Try again in a minute.");
    } finally {
      setDownloading(false);
    }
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
          {[["summary", "📋 Summary"], ["attendance", "🕘 Attendance"], ["visitors", "🪪 Visitors"], ["stock", "📦 Stock In / Out"], ["returns", "↩️ Returns"], ["machines", "🗄️ Assets"], ["staff", "👥 Staff"]].map(([k, l]) => <button key={k} type="button" className={tab === k ? "is-on" : ""} onClick={() => setTab(k)}>{l}</button>)}
        </div>
        {tab !== "staff" && <div className="gr-range">
          <select value={preset} onChange={(e) => choose(e.target.value)}>{PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}<option value="custom">Custom</option></select>
          {preset === "custom" && <><input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /><span>to</span><input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></>}
          {tab !== "summary" && <input className="gr-find" placeholder="Search" value={find} onChange={(e) => setFind(e.target.value)} />}
          {tab === "visitors" && <select value={visitorKind} onChange={(e) => setVisitorKind(e.target.value)}><option value="all">All types</option>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
          {["stock", "returns", "machines"].includes(tab) && <select value={stockDir} onChange={(e) => setStockDir(e.target.value)}><option value="all">In & out</option><option value="in">Inward</option><option value="out">Outward</option></select>}
          <button type="button" className="gr-excel" onClick={downloadExcel} disabled={downloading} title="Every category in one Excel file: Summary, Attendance, Visitors, Stock, Returns, Assets, Distributors, Staff">{downloading ? "Making Excel…" : "⬇ Download Excel"}</button>
          <button type="button" onClick={load} disabled={loading}>{loading ? "…" : "⟳"}</button>
        </div>}
      </div>
      {error && <div className="gr-error">{error}</div>}

      {tab === "summary" && <Sheet title={`Summary · ${dayLabel(range.from)} – ${dayLabel(range.to)}`} note="every category for these dates"
        cols={[["Category", (r) => r[0], (r) => <b>{r[0]}</b>], ["What", (r) => r[1]], ["Entries", (r) => r[2], (r) => num(r[2]), { num: 1 }], ["Cases", (r) => r[3], (r) => (r[3] === "" ? "" : num(r[3])), { num: 1 }], ["Amount", (r) => r[4], (r) => (r[4] === "" ? "" : money(r[4])), { num: 1 }]]}
        rows={summaryRows} />}

      {tab === "attendance" && <>
        <Sheet title="Attendance · day by day" note="employees and Office - Ops with hours; helpers and security by selfie"
          cols={[
            ["Date", (d) => d.day, (d) => dayLabel(d.day)],
            ["Name", (d) => d.name, (d) => <b>{d.name}</b>],
            ["Type", (d) => (d.crew || d.role === "ops" ? ROLE_LABEL[d.role] : "Employee")],
            ["Department", (d) => (d.staff_id ? deptOf.get(d.staff_id) || "" : "")],
            ["First IN", (d) => d.firstIn || "", (d) => (d.firstIn ? time(d.firstIn) : "")],
            ["Last OUT", (d) => d.lastOut || "", (d) => (d.inside ? <span className="gr-pill is-in">Inside</span> : d.noOut ? <span className="gr-pill is-warn">No OUT</span> : d.lastOut ? time(d.lastOut) : "")],
            ["Hours", (d) => (d.crew ? "" : d.ms), (d) => (d.crew ? "" : <b>{hoursText(d.ms)}</b>), { num: 1 }],
            ["IN", (d) => d.marks.filter((m) => m.kind === "in").length, null, { num: 1 }],
            ["OUT", (d) => d.marks.filter((m) => m.kind === "out").length, null, { num: 1 }],
            ["Marks (selfies)", () => "", (d) => <div className="gr-marks">{d.marks.map((m) => <span key={m.id} className={`gr-mark is-${m.kind}`}>{m.photo ? <Thumb src={m.photo} onOpen={setPhoto} label={`${m.name} ${m.kind}`} /> : null}{m.kind.toUpperCase()} {time(m.at)}</span>)}</div>],
          ]}
          rows={shownDays} empty="No attendance in these dates. Staff mark IN / OUT on the gate tablet." />
        <Sheet title="Attendance · per employee" note={`${dayLabel(range.from)} – ${dayLabel(range.to)}`}
          cols={[["Name", (s) => s.name, (s) => <b>{s.name}</b>], ["Days present", (s) => s.days, null, { num: 1 }], ["Total hours", (s) => s.ms, (s) => hoursText(s.ms), { num: 1 }], ["Average a day", (s) => (s.days ? s.ms / s.days : 0), (s) => hoursText(s.days ? s.ms / s.days : 0), { num: 1 }]]}
          rows={summary} empty="No employee attendance in these dates." />
      </>}

      {tab === "visitors" && <Sheet title="Visitors" note={inside.length ? `${inside.length} inside now` : ""}
        cols={[
          ["Date", (v) => v.in_at, (v) => dateCell(v.in_at)],
          ["In", (v) => v.in_at, (v) => time(v.in_at)],
          ["Out", (v) => v.out_at || "~", (v) => (v.out_at ? time(v.out_at) : dayOf(v.in_at) === today ? <span className="gr-pill is-in">Inside</span> : <span className="gr-pill is-warn">No OUT</span>)],
          ["Minutes inside", (v) => (v.out_at ? Math.round((new Date(v.out_at) - new Date(v.in_at)) / 60000) : ""), null, { num: 1 }],
          ["Type", (v) => KIND_LABEL[v.kind || "visitor"], (v) => <span className={`gr-pill is-kind-${v.kind || "visitor"}`}>{KIND_LABEL[v.kind || "visitor"]}</span>],
          ["Name", (v) => v.name, (v) => <b>{v.name}</b>],
          ["Mobile", (v) => v.phone || ""],
          ["Email", (v) => v.email || ""],
          ["Company", (v) => v.company || ""],
          ["Purpose", (v) => v.purpose || ""],
          ["Host", (v) => v.meet || ""],
          ["People", (v) => v.people || 1, null, { num: 1 }],
          ["Vehicle", (v) => v.vehicle || ""],
          ["Photo", () => "", (v) => (v.photo ? <Thumb src={v.photo} onOpen={setPhoto} label={v.name} /> : "")],
        ]}
        rows={visitors} total={["", "", "", "", "", `${visitors.length} visitors`]} empty="No visitors in these dates." />}

      {(tab === "stock" || tab === "returns") && <Sheet title={tab === "returns" ? "Returns inward / outward" : "Stock inward / outward"} note="a register only · Live Stock is not changed"
        cols={[
          ["Date", (s) => s.at, (s) => dateCell(s.at)],
          ["Time", (s) => s.at, (s) => time(s.at)],
          ["In / Out", (s) => s.direction, (s) => inOut(s.direction)],
          ...(tab === "returns" ? [["Regular / Expired", (s) => SUB_LABEL[s.sub] || "", (s) => (s.sub ? <span className={`gr-pill ${s.sub === "expired" ? "is-warn" : "is-kind-visitor"}`}>{SUB_LABEL[s.sub]}</span> : "")]] : []),
          ["Distributor / company", (s) => s.party || "", (s) => <b>{s.party}</b>],
          ["Cases", (s) => s.cases ?? "", (s) => (s.cases == null ? "" : num(s.cases)), { num: 1 }],
          ["Amount", (s) => (s.amount == null ? "" : Number(s.amount)), (s) => (s.amount == null ? "" : money(s.amount)), { num: 1 }],
          ["Delivery person", (s) => s.driver || ""],
          ["Mobile", (s) => s.driver_phone || ""],
          ["Invoice / DC", (s) => s.doc_no || ""],
          ["Vehicle", (s) => s.vehicle || ""],
          ["Handled by", (s) => s.staff || ""],
          ["Notes", (s) => s.notes || "", null, { wrap: 1 }],
          ["Photos", () => "", (s) => ((s.photos || []).length ? <div className="gr-marks">{s.photos.map((ph, n) => <Thumb key={n} src={ph} onOpen={setPhoto} label={n || s.direction === "in" ? "Invoice / DC" : "Goods"} />)}</div> : "")],
        ]}
        rows={stock}
        total={(() => { const lead = tab === "returns" ? 5 : 4; const t = Array(lead).fill(""); t[lead - 1] = `In ${stockTotals("in").cases} · Out ${stockTotals("out").cases} cases`; return [...t, num(stock.reduce((x, s) => x + (s.cases || 0), 0)), money(stock.reduce((x, s) => x + Number(s.amount || 0), 0))]; })()}
        empty={`No ${tab === "returns" ? "returns" : "stock entries"} in these dates.`} />}

      {tab === "machines" && <Sheet title="Assets inward / outward" note="machines, devices, SIMs, machine parts, others"
        cols={[
          ["Date", (m) => m.at, (m) => dateCell(m.at)],
          ["Time", (m) => m.at, (m) => time(m.at)],
          ["In / Out", (m) => m.direction, (m) => inOut(m.direction)],
          ["Asset", (m) => ASSET_LABEL[m.asset_type || "machine"], (m) => <span className="gr-pill is-kind-visitor">{ASSET_LABEL[m.asset_type || "machine"]}</span>],
          ["Brand", (m) => m.brand || ""],
          ["Device fitted", (m) => (m.has_device == null ? "" : m.has_device ? "Yes" : "No")],
          ["Device / name", (m) => m.device_name || m.vendor || "", (m) => <b>{m.device_name || m.vendor || ""}</b>],
          ["Serial", (m) => m.serial || ""],
          ["Vendor device ID", (m) => m.vendor_device_id || ""],
          ["Connection", (m) => (m.connectivity === "sim" ? "SIM" : m.connectivity === "wifi" ? "Wi-Fi" : "")],
          ["SIM number", (m) => m.sim_number || ""],
          ["Company / location", (m) => m.company || "", (m) => <b>{m.company}</b>],
          ["Vehicle", (m) => m.vehicle || ""],
          ["Brought / taken by", (m) => m.person || ""],
          ["Mobile", (m) => m.person_phone || ""],
          ["Handled by", (m) => m.staff || ""],
          ["Notes", (m) => m.notes || "", null, { wrap: 1 }],
          ["Photos", () => "", (m) => ((m.photos || []).length ? <div className="gr-marks">{m.photos.map((ph, n) => <Thumb key={n} src={ph} onOpen={setPhoto} label={m.direction === "in" ? "Invoice / DC" : "Asset"} />)}</div> : "")],
        ]}
        rows={machines} empty="No assets in these dates." />}

      {tab === "staff" && <div className="gr-card">
        <h3>Staff list <small>these names show on the tablet for attendance</small></h3>
        <p className="gr-hint">All employees from <b>Employees &amp; access</b> are here by themselves; a new employee appears within a minute, and name / department / phone follow that page. Add others here who mark attendance but don't use the dashboard (security, loaders, drivers). <b>Office - Ops</b> people (refillers) find their name under the Office - Ops card on the tablet and take a selfie.</p>
        <form className="gr-add" onSubmit={addStaff}>
          <input placeholder="Name *" value={newStaff.name} onChange={(e) => setNewStaff((s) => ({ ...s, name: e.target.value }))} />
          <input placeholder="Role / department" value={newStaff.role} onChange={(e) => setNewStaff((s) => ({ ...s, role: e.target.value }))} />
          <input placeholder="Phone" inputMode="numeric" value={newStaff.phone} onChange={(e) => setNewStaff((s) => ({ ...s, phone: e.target.value }))} />
          <select value={newStaff.team || ""} onChange={(e) => setNewStaff((s) => ({ ...s, team: e.target.value }))} title="Office - Ops people find their name under the Office - Ops card (with a selfie)">
            <option value="">Other staff</option>
            <option value="ops">🚚 Office - Ops</option>
          </select>
          <button type="submit" disabled={!newStaff.name.trim()}>+ Add</button>
        </form>
        {!data.staff.length ? <p className="gr-empty">No staff yet. Add the people who should mark attendance on the tablet.</p> : (
          <div className="gr-table-wrap"><table className="gr-table">
            <thead><tr><th>Name</th><th>Department / role</th><th>Phone</th><th>From</th><th>Today</th><th></th></tr></thead>
            <tbody>{data.staff.map((s) => (
              <tr key={s.id} className={s.active ? "" : "is-off"}>
                <td><b>{s.name}</b></td><td>{s.role || "—"}</td><td>{s.phone || "—"}</td>
                <td>{s.employee ? <span className="gr-pill is-kind-visitor">Employees</span> : s.team === "ops" ? <span className="gr-pill is-kind-delivery">🚚 Office - Ops</span> : <span className="gr-pill is-kind-vendor">Added here</span>}</td>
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
