import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { downloadExcel } from "./nxExcel.js";
import NutanixUsers from "./NutanixUsers.jsx";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/* Nutanix dashboard: Nutanix's machines on their own (not in Live Stock / Sale Data), laid out like
   a business dashboard. Filled by uploading the Transactions Log (CSV) (the scheduled
   report emails). See nutanixDashboard.js on the server. */

const API = axios.create({ baseURL: "https://whatsapp-bot-backend-b3nb.onrender.com" });
// Snackit black & gold: gold for the main series, pale champagne for the second, warm grey for fails.
const BLUE = "#f2c94c";
const LIGHT = "#8a7440";
const SNACK = "#efe6cf";
const FAIL = "#4a4438";
const COMBO = "#8a7440";
const PRESETS = [["today", "Today"], ["yesterday", "Yesterday"], ["7d", "Last 7 days"], ["9d", "Last 9 days"], ["month", "This month"], ["last", "Last month"], ["30d", "Last 30 days"], ["custom", "Custom"]];

// Other companies' names (the report software) are never shown on this dashboard.
const hideNames = (text) => String(text ?? "").replace(/\s*\((?:wendor|vnetra|vendekin)\)/gi, "").replace(/[\s_-]*\b(?:wendor|vnetra|vendekin)\b[\s_-]*/gi, " ").replace(/\s{2,}/g, " ").trim();
const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (date, days) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
function rangeFor(preset, today) {
  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") return { from: addDays(today, -1), to: addDays(today, -1) };
  if (preset === "7d") return { from: addDays(today, -6), to: today };
  if (preset === "30d") return { from: addDays(today, -29), to: today };
  if (preset === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (preset === "last") {
    const first = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    first.setUTCMonth(first.getUTCMonth() - 1);
    return { from: first.toISOString().slice(0, 10), to: addDays(`${today.slice(0, 7)}-01`, -1) };
  }
  return { from: addDays(today, -8), to: today };
}
const inr = (n, decimals = 0) => `₹${(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
const num = (n) => (Number(n) || 0).toLocaleString("en-IN");
const money = (n) => (Number(n) || 0).toFixed(2);
const dateLabel = (d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const shortDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const monthLabel = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
const hourLabel = (h) => {
  if (h == null) return "—";
  const name = (x) => `${((x + 11) % 12) + 1} ${x < 12 || x === 24 ? "AM" : "PM"}`;
  return `${name(h)}–${name(h + 1)}`.replace(/ AM–(\d+) AM/, "–$1 AM").replace(/ PM–(\d+) PM/, "–$1 PM");
};
const shortHour = (h) => `${((h + 11) % 12) + 1}${h < 12 ? "a" : "p"}`;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekdayOf = (d) => new Date(`${d}T00:00:00`).getDay();
// Payment Gateway in the Transactions Log: vendekin-points = Vend Tokens, sodexo = Pluxee card.
const METHOD = { vend_tokens: ["Vend Tokens", "#f2c94c"], upi: ["UPI", "#efe6cf"], pluxee: ["Pluxee Card", "#c8893a"], cash: ["Cash", "#8a7440"], card: ["Card", "#a0896a"], "": ["Not known", "#4a4438"] };
const methodName = (m) => METHOD[m]?.[0] || String(m || "Other").toUpperCase();
const methodColor = (m) => METHOD[m]?.[1] || "#6b6250";
// Chart pop-ups: dark box, ivory title, bright gold values (always readable, whatever the bar's colour).
const TIP = { contentStyle: { background: "#141416", border: "1px solid rgba(242,201,76,0.45)", borderRadius: 10, boxShadow: "0 10px 30px rgba(0,0,0,0.5)" }, labelStyle: { color: "#f6f1e3", fontWeight: 600 }, itemStyle: { color: "#f2c94c", fontWeight: 700 } };
const KIND = { beverage: "Beverages", snack: "Snacks", combo: "Combo & others" };
const TYPE = { beverage: "Beverage", snack: "Snack", combo: "Combo / other" };

function Icon({ kind }) {
  const paths = {
    bag: <><path d="M6 7h12l-1 13H7z" /><path d="M9 7a3 3 0 0 1 6 0" /><path d="M9.5 12.5l1.8 1.8 3.2-3.3" /></>,
    machine: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h5M8 10h5M8 13h5M16 7v6M9 17h6" /></>,
  };
  return <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[kind]}</svg>;
}

function ChartTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="nx-tip">
      <b>{row.label || label}</b>
      {payload.map((item) => <span key={item.dataKey}><i style={{ background: item.color || item.payload?.fill }} />{item.name}: {inr(item.value, 2)}</span>)}
      {row.orders != null && <span className="nx-tip-muted">{num(row.orders)} orders · {num(row.units)} items</span>}
    </div>
  );
}

// The small ⬇ button on each card: its sheet as an Excel file.
function Dl({ onClick, busy }) {
  return <button type="button" className="nx-dl" onClick={onClick} disabled={busy} title="Download Excel" aria-label="Download Excel">{busy ? "…" : "⬇"}<span>Excel</span></button>;
}

function TopTable({ title, columns, rows, empty, more, onMore, showing, download }) {
  return (
    <section className="nx-card nx-table-card">
      <header className="nx-card-head"><h3>{title}</h3>{download}</header>
      <div className="nx-table-wrap">
        <table className="nx-table">
          <thead><tr>{columns.map((c) => <th key={c.label} className={c.num ? "is-num" : ""}>{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.length ? rows.map((row, i) => (
              <tr key={i}>{columns.map((c) => <td key={c.label} className={c.num ? "is-num" : ""}>{c.value(row)}</td>)}</tr>
            )) : <tr><td colSpan={columns.length} className="nx-empty">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {more && <button type="button" className="nx-more" onClick={onMore}>{showing ? "Show less" : more}</button>}
    </section>
  );
}

// Keeps the last few date ranges' numbers in the browser (for an instant start next time).
function savePage(key, value) {
  try {
    const keys = JSON.parse(localStorage.getItem("nx-page-keys") || "[]").filter((k) => k !== key);
    keys.unshift(key);
    for (const old of keys.splice(4)) localStorage.removeItem(old);
    localStorage.setItem(key, JSON.stringify(value));
    localStorage.setItem("nx-page-keys", JSON.stringify(keys));
  } catch { /* browser storage full: just skip */ }
}

export default function NutanixDashboard({ token, onExpired }) {
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  // Last month first: the monthly reports (Sales By Machine) cover whole months.
  const [preset, setPreset] = useState("last");
  const [custom, setCustom] = useState(() => rangeFor("last", istToday()));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [period, setPeriod] = useState("daily");
  const [chartBy, setChartBy] = useState("day");
  const [gridBy, setGridBy] = useState("day");
  const [more, setMore] = useState({ machines: false, products: false, beverage: false, snack: false });
  const [uploading, setUploading] = useState(false);
  const [productFind, setProductFind] = useState("");
  const [productKind, setProductKind] = useState("all");
  const [allProducts, setAllProducts] = useState(false);
  const [topBy, setTopBy] = useState("day");
  const [topMeasure, setTopMeasure] = useState("sales");
  const [peakMeasure, setPeakMeasure] = useState("sales");
  const [checkAll, setCheckAll] = useState(false);
  const [showUsers, setShowUsers] = useState(false);
  const fileInput = useRef(null);
  // The report emails (Gmail): status and "Check email now".
  const [mail, setMail] = useState(null);
  const [mailBusy, setMailBusy] = useState(false);

  const range = preset === "custom" ? custom : rangeFor(preset, istToday());
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    // The last numbers seen for these dates show at once; the fresh ones replace them when they come.
    const cacheKey = `nx-page:${range.from}|${range.to}`;
    try { const saved = JSON.parse(localStorage.getItem(cacheKey) || "null"); if (saved) setData(saved); } catch { /* nothing saved */ }
    try {
      const fresh = (await API.get("/nutanix/overview", { headers, params: range })).data;
      setData(fresh);
      savePage(cacheKey, fresh);
    } catch (err) {
      if (err.response?.status === 401 && onExpired) { onExpired(); return; }
      setError(err.response?.data?.error || "Could not load the Nutanix dashboard");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headers, range.from, range.to, onExpired]);
  useEffect(() => { const timer = setTimeout(load, 0); return () => clearTimeout(timer); }, [load]);
  const isOwner = Boolean(data?.manage);
  useEffect(() => { if (isOwner) API.get("/nutanix/mail", { headers }).then((r) => setMail(r.data)).catch(() => {}); }, [headers, isOwner]);
  const [mailFiles, setMailFiles] = useState(false);
  const checkMail = async (retry = false) => {
    setMailBusy(true);
    setError("");
    setNotice("");
    try {
      const r = (await API.post(retry ? "/nutanix/mail/retry" : "/nutanix/mail/check", {}, { headers, timeout: 180000 })).data;
      if (r.errors?.length) setMailFiles(true);
      setMail(r.status);
      const names = { sales_by_product: "Sales By Product", sales_by_machine: "Sales By Machine", sales_by_location: "Sales By Location (Days)" };
      setNotice(r.imported.length
        ? `📧 Loaded from email: ${r.imported.map((f) => `${names[f.report] || "Transactions"} ${f.day_from === f.day_to ? dateLabel(f.day_from) : `${dateLabel(f.day_from)} – ${dateLabel(f.day_to)}`}`).join(" · ")}${r.errors.length ? ` · ${r.errors.length} file(s) couldn't be read` : ""}`
        : `📧 No new reports in the email${r.errors.length ? ` (${r.errors.length} file(s) couldn't be read)` : ""}${r.duplicates ? ` · ${r.duplicates} repeated file(s) skipped` : ""}.`);
      if (r.imported.length) load();
    } catch (err) {
      setError(err.response?.data?.error || "Could not check the email");
    } finally {
      setMailBusy(false);
    }
  };

  const upload = async (files) => {
    if (!files?.length) return;
    setUploading(true);
    setError("");
    setNotice("");
    const done = [];
    try {
      for (const file of files) {
        // A CSV (the Transactions Log, ~17 MB a month) is sent compressed: about a tenth of the size.
        const gzip = /\.csv$/i.test(file.name) && typeof CompressionStream !== "undefined";
        const blob = gzip ? await new Response(file.stream().pipeThrough(new CompressionStream("gzip"))).blob() : file;
        const data64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        const result = (await API.post("/nutanix/upload", { file: { name: file.name, data: data64, gzip } }, { headers, timeout: 180000 })).data;
        const when = result.day_from === result.day_to ? dateLabel(result.day_from) : `${dateLabel(result.day_from)} – ${dateLabel(result.day_to)}`;
        done.push(result.report === "sales_by_location"
          ? `Sales By Location (Days), ${when}: ${inr(result.sales)} · ${num(result.locations)} locations — see “Check against the daily summary report”`
          : result.report === "sales_by_product"
          ? `Sales By Product, ${when}: ${inr(result.sales)} · ${num(result.sold)} items · ${num(result.products)} products`
          : result.report === "sales_by_machine"
          ? `Sales By Machine, ${when}: ${inr(result.sales)} · ${num(result.sold)} items · ${result.machines} machines`
          : `Transactions, ${when}: ${inr(result.sales)} · ${num(result.sold)} items sold · ${num(result.failed)} failed vends · ${result.machines} machines`);
      }
      setNotice(`✅ Uploaded. ${done.join(" · ")}`);
      load();
    } catch (err) {
      setError(err.response?.data?.error || "Could not read that report");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  // Uploads, the report email, the summary check and product types: only the owner sees them.
  const manage = Boolean(data?.manage);
  const t = data?.totals;
  const s = data?.summary?.[period];
  const hasStrip = Boolean(data?.range.last);
  // Only month totals in these dates (Sales By Machine): show the months.
  // Only month totals in these dates (the monthly PDFs, no day-by-day log): show the months.
  const noDays = !(data?.daily || []).some((d) => d.total) && Boolean(data?.totals_periods?.length || data?.product_periods?.length);
  // Dates after the last uploaded day (e.g. Today before today's log is uploaded).
  const uploadedTo = [data?.range.last, data?.range.totals_last].filter(Boolean).sort().pop();
  const notYet = data && uploadedTo && data.range.to > uploadedTo ? { all: data.range.from > uploadedTo, upTo: uploadedTo } : null;
  const chartView = noDays ? "month" : chartBy;
  const gridView = noDays ? "month" : gridBy;
  const totalsNote = data?.totals_periods?.length ? `Includes month totals from the Sales By Machine report (${data.totals_periods.map((p) => (p.from.slice(0, 7) === p.to.slice(0, 7) && p.from.endsWith("-01") ? monthLabel(p.from.slice(0, 7)) : `${dateLabel(p.from)} – ${dateLabel(p.to)}`)).join(", ")}), with no day-by-day split.` : "";
  const chartRows = chartView === "day"
    ? (data?.daily || []).map((d) => ({ ...d, key: d.date, label: dateLabel(d.date), tick: d.date }))
    : (data?.monthly || []).map((m) => ({ ...m, key: m.month, label: monthLabel(m.month), tick: monthLabel(m.month) }));
  const tooManyLabels = chartRows.length > (typeof window !== "undefined" && window.innerWidth < 700 ? 0 : 16);
  const machines = data?.machines || [];
  const products = data?.products || [];
  const beverages = products.filter((p) => p.kind === "beverage");
  const snacks = products.filter((p) => p.kind === "snack");
  const okOrders = t?.orders || 0;
  const failOrders = t?.failed || 0;
  const perf = [{ name: "Fail", value: failOrders, fill: FAIL }, { name: "Success", value: okOrders, fill: BLUE }];
  const kinds = data?.kinds;
  const kindKeys = ["beverage", "snack", ...(kinds?.combo?.sales ? ["combo"] : [])];
  const kindColor = { beverage: BLUE, snack: SNACK, combo: COMBO };
  const kindTotal = kindKeys.reduce((sum, k) => sum + (kinds?.[k]?.sales || 0), 0);
  const kindPie = kinds ? kindKeys.map((k) => ({ name: KIND[k], value: kinds[k].sales, fill: kindColor[k] })) : [];
  const gridCols = gridView === "day" ? (data?.daily || []).map((d) => d.date) : (data?.monthly || []).map((m) => m.month);
  const gridRows = machines.filter((m) => gridCols.some((c) => (gridView === "day" ? m.days : m.months)[c]));
  const gridMax = Math.max(1, ...gridRows.flatMap((m) => gridCols.map((c) => (gridView === "day" ? m.days : m.months)[c] || 0)));
  const sold = machines.filter((m) => m.sales || m.units);
  const soldMax = Math.max(1, ...sold.map((m) => m.sales));
  const sum = (key) => sold.reduce((x, m) => x + (Number(m[key]) || 0), 0);
  // Cash columns only when something was paid in cash in these dates.
  const anyCash = sold.some((m) => m.cash || m.cash_qty);
  const pct = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(2)}%` : "0%");
  // Sales by Product: every product, searchable, beverages / snacks.
  const productSales = products.reduce((x, p) => x + p.sales, 0);
  const productMax = Math.max(1, ...products.map((p) => p.sales));
  // Typing in the product search stays smooth: the list follows a moment later.
  const deferredFind = useDeferredValue(productFind);
  const find = deferredFind.trim().toLowerCase();
  const productRows = products.filter((p) => (productKind === "all" || p.kind === productKind) && (!find || `${p.name} ${p.brand || ""} ${p.code || ""}`.toLowerCase().includes(find)));
  const productShown = allProducts ? productRows : productRows.slice(0, 25);
  // Top 15 beverages and snacks, date wise or month wise.
  const topView = noDays ? "month" : topBy;
  const topMonths = [...new Set([...(data?.monthly || []).map((m) => m.month), ...products.flatMap((p) => Object.keys(p.months || {}))])].sort();
  const topCols = topView === "day" ? (data?.daily || []).map((d) => d.date) : topMonths;
  const topValues = (p) => (topView === "day" ? (topMeasure === "sales" ? p.days : p.days_qty) : (topMeasure === "sales" ? p.months : p.months_qty)) || {};
  const topShow = (v) => (v ? num(Math.round(v)) : "–");
  // Peak hours (from each sale's time) and peak days.
  const pm = peakMeasure;
  const pmShow = (v) => (pm === "sales" ? inr(v) : `${num(v)} orders`);
  const hours = data?.hours || [];
  const hasHours = hours.some((h) => h.orders);
  const usedHours = hasHours ? hours.filter((h) => h.orders).map((h) => h.hour) : [];
  const hourCols = usedHours.length ? Array.from({ length: Math.max(...usedHours) - Math.min(...usedHours) + 1 }, (_, i) => Math.min(...usedHours) + i) : [];
  const hourBars = hourCols.map((h) => ({ hour: h, label: shortHour(h), value: hours[h]?.[pm] || 0 }));
  const peakHour = hourBars.reduce((a, b) => (b.value > (a?.value || 0) ? b : a), null);
  const dayHour = new Map((data?.day_hours || []).map((r) => [`${r.date}|${r.hour}`, r]));
  const hourDays = [...new Set((data?.day_hours || []).map((r) => r.date))].sort();
  const heatMax = Math.max(1, ...(data?.day_hours || []).map((r) => r[pm]));
  const salesDays = (data?.daily || []).filter((d) => d.total || d.orders);
  const dayValue = (d) => (pm === "sales" ? d.total : d.orders);
  const weekdays = WEEKDAYS.map((name, i) => {
    const list = salesDays.filter((d) => weekdayOf(d.date) === i);
    return { name, days: list.length, value: list.length ? list.reduce((x, d) => x + dayValue(d), 0) / list.length : 0 };
  });
  const bestWeekday = weekdays.reduce((a, b) => (b.value > a.value ? b : a), weekdays[0]);
  const topDays = [...salesDays].sort((a, b) => dayValue(b) - dayValue(a)).slice(0, 7);
  const peakPills = (
    <div className="nx-pills is-small">
      <button type="button" className={pm === "sales" ? "is-on" : ""} onClick={() => setPeakMeasure("sales")}>₹ Sales</button>
      <button type="button" className={pm === "orders" ? "is-on" : ""} onClick={() => setPeakMeasure("orders")}>Orders</button>
    </div>
  );
  // Payment methods: UPI, Vend Tokens, Pluxee card…
  const payments = data?.payments || [];
  const payTotal = payments.reduce((x, m) => x + m.sales, 0);
  const payPie = payments.map((m) => ({ name: methodName(m.method), value: m.sales, fill: methodColor(m.method) }));
  const payMethods = payments.map((m) => m.method);
  const payDays = [...new Set((data?.payments_daily || []).map((r) => r.date))].sort().reverse();
  const payDay = new Map((data?.payments_daily || []).map((r) => [`${r.date}|${r.method}`, r]));
  const setProductType = async (key, kind) => {
    try { await API.patch(`/nutanix/products/${encodeURIComponent(key)}`, { kind }, { headers }); load(); } catch { setError("Could not save the product type"); }
  };


  // ---------- Check against the daily summary report ----------
  const check = data?.check;
  const placeName = (l) => (/^not mentioned/i.test(l) ? "Location not set" : l);
  const badDays = (check?.days || []).filter((d) => Math.abs(d.diff) >= 1);
  const checkRows = checkAll ? check?.days || [] : badDays;
  const checkNote = (d) => (Math.abs(d.diff) < 1 ? "Matches" : !d.ours && d.report ? "Sales for this day not uploaded" : d.ours > d.report ? "Dashboard higher" : "Dashboard lower — some sales missing");

  // ---------- Excel: one sheet per card ----------
  const [dlBusy, setDlBusy] = useState("");
  const rangeText = data ? (data.range.from === data.range.to ? dateLabel(data.range.from) : `${dateLabel(data.range.from)} – ${dateLabel(data.range.to)}`) : "";
  const noteFor = (extra) => [`Nutanix · ${rangeText}`, extra, `Downloaded ${new Date().toLocaleString("en-IN")}`].filter(Boolean).join(" · ");
  const share = (part, whole) => (whole ? part / whole : 0);
  const C = (header, type = "text", width) => ({ header, type, width });
  const productSheet = (name, list, title) => ({
    name, title, note: noteFor(),
    columns: [C("#", "int", 5), C("Product", "text", 42), C("Brand"), C("Code"), C("Type"), C("Price (₹)", "money"), C("Quantity", "int"), C("Total Sales (₹)", "money"), C("Share", "pct")],
    rows: list.map((p, i) => [i + 1, p.name, p.brand || "", p.code || "", TYPE[p.kind] || p.kind || "", p.price || null, p.units, p.sales, share(p.sales, productSales)]),
    total: list.length ? ["", `${list.length} products`, "", "", "", null, list.reduce((x, p) => x + p.units, 0), list.reduce((x, p) => x + p.sales, 0), share(list.reduce((x, p) => x + p.sales, 0), productSales)] : null,
  });
  const gridSheet = (name, title, cols, view, list, valueOf, label, type) => ({
    name, title, note: noteFor(),
    columns: [C(label, "text", 36), ...cols.map((c) => C(view === "day" ? shortDay(c) : monthLabel(c), type, 11)), C("Total", type)],
    rows: list.map((x) => { const v = valueOf(x); const cells = cols.map((c) => v[c] || 0); return [x.label, ...cells, cells.reduce((a, b) => a + b, 0)]; }),
    total: list.length ? ["Total", ...cols.map((c) => list.reduce((a, x) => a + (valueOf(x)[c] || 0), 0)), list.reduce((a, x) => a + cols.reduce((b, c) => b + (valueOf(x)[c] || 0), 0), 0)] : null,
  });
  const SHEETS = {
    check: () => check && ({
      name: "Check vs summary", title: "Check against the daily summary report", note: noteFor(`report ${dateLabel(check.from)} – ${dateLabel(check.to)}`),
      columns: [C("Date", "date"), C("Day"), ...check.locations.map((l) => C(`Report · ${placeName(l)}`, "money")), C("Report total (₹)", "money"), C("Dashboard (₹)", "money"), C("Difference (₹)", "money"), C("Note", "text", 34)],
      rows: check.days.map((d) => [d.date, WEEKDAYS[weekdayOf(d.date)], ...check.locations.map((l) => d.locations[l] || 0), d.report, d.ours, d.diff, checkNote(d)]),
      total: ["Total", "", ...check.locations.map((l) => check.days.reduce((x, d) => x + (d.locations[l] || 0), 0)), check.report, check.ours, check.ours - check.report, ""],
    }),
    summary: () => ({
      name: "Summary", title: "Nutanix — Summary", note: noteFor(),
      columns: [C("Measure", "text", 28), C("Value", "text", 18)],
      rows: [
        ["Sales (₹)", t?.sales || 0], ["Cash sales (₹)", t?.cash || 0], ["Cashless sales (₹)", t?.cashless || 0],
        ["Avg product value (₹)", t?.avg_product || 0], ["Avg order value (₹)", t?.avg_order || 0],
        ["Items sold", t?.units || 0], ["Orders", t?.orders || 0], ["Failed vends", t?.failed || 0],
        ["Total machines", t?.machines || 0], ["Active machines", t?.active || 0], ["Inactive machines", t?.inactive || 0],
        ["Peak hour", hourLabel(t?.peak_hour)],
        ...["daily", "weekly", "monthly"].flatMap((k) => { const x = data?.summary?.[k]; if (!x) return []; const word = k === "daily" ? "Latest day" : k === "weekly" ? "Last 7 days" : "Last 30 days"; return [
          [`${word} (${dateLabel(x.from)} – ${dateLabel(x.to)}) · sales (₹)`, x.sales], [`${word} · change vs before`, x.change != null ? `${x.change}%` : "—"], [`${word} · orders`, x.orders], [`${word} · failed`, x.failed],
          [`${word} · top machine`, x.machine ? `${x.machine.id} ${x.machine.name || ""} (${x.machine.orders})` : "—"], [`${word} · top product`, x.product ? `${x.product.name} (${x.product.qty})` : "—"], [`${word} · peak hour`, hourLabel(x.peak_hour)],
        ]; }),
      ],
    }),
    performance: () => ({
      name: chartView === "day" ? "Sales by date" : "Sales by month", title: `Sales Performance — ${chartView === "day" ? "date wise" : "monthly"}`, note: noteFor(),
      columns: [chartView === "day" ? C("Date", "date") : C("Month"), ...(chartView === "day" ? [C("Day")] : []), C("Cash (₹)", "money"), C("Cashless (₹)", "money"), C("Total (₹)", "money"), C("Orders", "int"), C("Items", "int")],
      rows: chartRows.map((r) => [chartView === "day" ? r.date : monthLabel(r.month), ...(chartView === "day" ? [WEEKDAYS[weekdayOf(r.date)]] : []), r.cash, r.cashless, r.total, r.orders, r.units]),
      total: chartRows.length ? ["Total", ...(chartView === "day" ? [""] : []), ...["cash", "cashless", "total", "orders", "units"].map((k) => chartRows.reduce((x, r) => x + (Number(r[k]) || 0), 0))] : null,
    }),
    payments: () => ({
      name: "Payment methods", title: "Payment Methods", note: noteFor(),
      columns: [C("Method", "text", 18), C("Sales (₹)", "money"), C("Share", "pct"), C("Orders", "int"), C("Items", "int")],
      rows: payments.map((m) => [methodName(m.method), m.sales, share(m.sales, payTotal), m.orders, m.units]),
      total: payments.length ? ["Total", payTotal, 1, payments.reduce((x, m) => x + m.orders, 0), payments.reduce((x, m) => x + m.units, 0)] : null,
    }),
    payDays: () => ({
      name: "Payments by day", title: "Payment Methods by Day (₹)", note: noteFor(),
      columns: [C("Date", "date"), C("Day"), ...payMethods.map((m) => C(methodName(m), "money")), C("Total (₹)", "money")],
      rows: [...payDays].reverse().map((d) => { const cells = payMethods.map((m) => payDay.get(`${d}|${m}`)?.sales || 0); return [d, WEEKDAYS[weekdayOf(d)], ...cells, cells.reduce((x, v) => x + v, 0)]; }),
      total: payDays.length ? ["Total", "", ...payments.map((m) => m.sales), payTotal] : null,
    }),
    byMachine: () => ({
      name: "Sales by machine", title: "Sales by Machine", note: noteFor(),
      columns: [C("#", "int", 5), C("Machine ID"), C("Machine Name", "text", 40), C("Location"), C("Supervisor"), C("Quantity", "int"), C("Cash Qty", "int"), C("Cashless Qty", "int"), C("Total Sales (₹)", "money"), C("Cash Sales (₹)", "money"), C("Cashless Sales (₹)", "money"), C("Share", "pct")],
      rows: sold.map((m, i) => [i + 1, m.id, m.name, m.location || (/pune/i.test(m.name) ? "Pune" : "Bangalore"), m.supervisor || "", m.units, m.cash_qty || 0, m.cashless_qty || 0, m.sales, m.cash || 0, m.cashless || 0, share(m.sales, t?.sales || 0)]),
      total: sold.length ? ["", `All ${sold.length} machines`, "", "", "", sum("units"), sum("cash_qty"), sum("cashless_qty"), sum("sales"), sum("cash"), sum("cashless"), share(sum("sales"), t?.sales || 0)] : null,
    }),
    topMachines: () => ({
      name: "Top machines", title: "Top Selling Machines", note: noteFor(),
      columns: [C("#", "int", 5), C("Machine ID"), C("Name", "text", 40), C("Revenue (₹)", "money"), C("Items", "int"), C("Orders", "int")],
      rows: machines.map((m, i) => [i + 1, m.id, m.name, m.sales, m.units || 0, m.orders || 0]),
      total: machines.length ? ["", "Total", "", machines.reduce((x, m) => x + m.sales, 0), machines.reduce((x, m) => x + (m.units || 0), 0), machines.reduce((x, m) => x + (m.orders || 0), 0)] : null,
    }),
    topProducts: () => productSheet("Top products", products, "Top Selling Products"),
    machinePerf: () => ({
      name: "Machine performance", title: "Machine Performance (vends)", note: noteFor(),
      columns: [C("Result", "text", 16), C("Orders", "int"), C("Share", "pct")],
      rows: [["Success", okOrders, share(okOrders, okOrders + failOrders)], ["Fail", failOrders, share(failOrders, okOrders + failOrders)]],
      total: ["Total", okOrders + failOrders, okOrders + failOrders ? 1 : 0],
    }),
    kinds: () => ({
      name: "Beverages vs snacks", title: "Beverages vs Snacks", note: noteFor(data?.kinds_by === "machine" ? "by machine type" : "by product"),
      columns: [C("Type", "text", 18), C("Sales (₹)", "money"), C("Share", "pct"), C("Items", "int"), C("Products", "int")],
      rows: kindKeys.map((k) => [KIND[k], kinds?.[k]?.sales || 0, share(kinds?.[k]?.sales || 0, kindTotal), kinds?.[k]?.units || 0, kinds?.[k]?.products || null]),
      total: ["Total", kindTotal, kindTotal ? 1 : 0, kindKeys.reduce((x, k) => x + (kinds?.[k]?.units || 0), 0), null],
    }),
    beverages: () => productSheet("Top beverages", beverages, "Top Selling Beverages"),
    snacks: () => productSheet("Top snacks", snacks, "Top Selling Snacks"),
    peakHours: () => [
      {
        name: "Peak hours", title: "Peak Hours — whole period", note: noteFor(),
        columns: [C("Hour", "text", 14), C("Sales (₹)", "money"), C("Orders", "int"), C("Items", "int")],
        rows: hourCols.map((h) => [hourLabel(h), hours[h]?.sales || 0, hours[h]?.orders || 0, hours[h]?.units || 0]),
        total: hourCols.length ? ["Total", ...["sales", "orders", "units"].map((k) => hourCols.reduce((x, h) => x + (hours[h]?.[k] || 0), 0))] : null,
      },
      ...[["sales", "Hours by day (₹)", "money"], ["orders", "Hours by day (orders)", "int"]].map(([key, name, type]) => ({
        name, title: `Peak Hours — day by day (${key === "sales" ? "₹ sales" : "orders"})`, note: noteFor(),
        columns: [C("Date", "date"), C("Day"), ...hourCols.map((h) => C(shortHour(h), type, 9)), C("Total", type), C("Peak hour", "text", 14)],
        rows: hourDays.map((d) => { const cells = hourCols.map((h) => dayHour.get(`${d}|${h}`)?.[key] || 0); const best = cells.indexOf(Math.max(...cells)); return [d, WEEKDAYS[weekdayOf(d)], ...cells, cells.reduce((x, v) => x + v, 0), cells[best] ? hourLabel(hourCols[best]) : ""]; }),
      })),
    ],
    peakDays: () => ({
      name: "Peak days", title: "Peak Days — average per day of the week", note: noteFor(),
      columns: [C("Day of week"), C("Days counted", "int"), C("Avg sales (₹)", "money"), C("Avg orders", "int")],
      rows: WEEKDAYS.map((name, i) => { const list = salesDays.filter((d) => weekdayOf(d.date) === i); return [name, list.length, list.length ? list.reduce((x, d) => x + d.total, 0) / list.length : 0, list.length ? list.reduce((x, d) => x + d.orders, 0) / list.length : 0]; }),
    }),
    busiest: () => {
      const list = [...salesDays].sort((a, b) => dayValue(b) - dayValue(a));
      return {
        name: "Busiest days", title: `Busiest Days (by ${pm === "sales" ? "sales" : "orders"})`, note: noteFor("every day with sales, busiest first"),
        columns: [C("#", "int", 5), C("Date", "date"), C("Day"), C("Orders", "int"), C("Items", "int"), C("Sales (₹)", "money")],
        rows: list.map((d, i) => [i + 1, d.date, WEEKDAYS[weekdayOf(d.date)], d.orders, d.units, d.total]),
        total: list.length ? ["", "Total", "", list.reduce((x, d) => x + d.orders, 0), list.reduce((x, d) => x + d.units, 0), list.reduce((x, d) => x + d.total, 0)] : null,
      };
    },
    top15: () => [["Beverages", beverages.slice(0, 15)], ["Snacks", snacks.slice(0, 15)]].map(([title, list]) => gridSheet(
      `Top 15 ${title.toLowerCase()}`, `Top 15 ${title} — ${topView === "day" ? "date wise" : "month wise"} (${topMeasure === "sales" ? "₹ sales" : "quantity"})`,
      topCols, topView, list.map((p, i) => ({ ...p, label: `${i + 1}. ${p.name}` })), topValues, title.slice(0, -1), topMeasure === "sales" ? "money" : "int",
    )),
    allProducts: () => productSheet("Sales by product", productRows, `Sales by Product${productKind !== "all" ? ` — ${KIND[productKind]}` : ""}${find ? ` — "${productFind}"` : ""}`),
    machineGrid: () => gridSheet(
      gridView === "day" ? "Machines by date" : "Machines by month", `Machines ${gridView === "day" ? "date wise" : "month wise"} — Revenue (₹)`,
      gridCols, gridView, gridRows.map((m) => ({ ...m, label: `${m.id} · ${m.name}` })), (m) => (gridView === "day" ? m.days : m.months), "Machine", "money",
    ),
  };
  const download = async (key, fileTitle) => {
    setDlBusy(key);
    try {
      const keys = key === "all" ? Object.keys(SHEETS) : [key];
      const sheets = keys.flatMap((k) => [].concat(SHEETS[k]())).filter(Boolean);
      const span = data ? (data.range.from === data.range.to ? data.range.from : `${data.range.from} to ${data.range.to}`) : "";
      await downloadExcel(`Nutanix ${fileTitle} ${span}`, sheets);
    } catch (err) {
      console.log("EXCEL ERROR:", err);
      setError("Could not make the Excel file");
    } finally {
      setDlBusy("");
    }
  };
  const dl = (key, fileTitle) => <Dl busy={dlBusy === key} onClick={() => download(key, fileTitle)} />;

  const productColumns = [
    { label: "Name", value: (p) => p.name },
    { label: "Quantity", value: (p) => num(p.units), num: true },
    { label: "Total Sales(₹)", value: (p) => money(p.sales), num: true },
  ];

  return (
    <div className="nx-page">
      <div className="nx-top">
        <h2>Business Dashboard <span className="nx-brand">Nutanix</span></h2>
        <div className="nx-top-actions">
          <label className="nx-range">
            <span aria-hidden="true">📅</span>
            <select value={preset} onChange={(e) => { const v = e.target.value; if (v === "custom") setCustom(range); setPreset(v); }}>
              {PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <b>{data ? (data.range.from === data.range.to ? dateLabel(data.range.from) : `${dateLabel(data.range.from)} - ${dateLabel(data.range.to)}`) : "…"}</b>
          </label>
          {preset === "custom" && <span className="nx-custom">
            <input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
            <span>to</span>
            <input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
          </span>}
          <button type="button" className={`nx-icon-btn${loading ? " is-spinning" : ""}`} title={loading ? "Updating…" : "Refresh"} onClick={load} disabled={loading}>⟳</button>
          <button type="button" className="nx-dl-all" onClick={() => download("all", "dashboard")} disabled={!data || Boolean(dlBusy)} title="Every card in one Excel file, one sheet each">{dlBusy === "all" ? "Making Excel…" : "⬇ Download all (Excel)"}</button>
          {manage && <button type="button" className={`nx-dl-all${showUsers ? " is-on" : ""}`} onClick={() => setShowUsers((v) => !v)} title="Who can log in to this dashboard">👥 Logins</button>}
          {manage && <button type="button" className="nx-upload" onClick={() => fileInput.current?.click()} disabled={uploading}>{uploading ? "Reading…" : "⬆ Upload report"}</button>}
          {manage && <input ref={fileInput} type="file" accept=".pdf,.xlsx,.xls,.csv" multiple hidden onChange={(e) => upload([...e.target.files])} />}
        </div>
      </div>

      {manage && showUsers && <NutanixUsers headers={headers} onClose={() => setShowUsers(false)} />}
      {manage && mail && <div className={`nx-mail ${mail.configured ? (mail.last_error ? "is-bad" : "is-on") : ""}`}>
        <span>📧 {mail.configured
          ? <>Reports from email <b>{mail.address}</b>{mail.last_check ? ` · checked ${new Date(mail.last_check).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : " · not checked yet"}{mail.files?.[0] ? ` · last: ${hideNames(mail.files[0].file_name)}${mail.files[0].status === "failed" ? " (couldn't read)" : ""}` : ""}{mail.duplicates ? ` · ${mail.duplicates} repeated file${mail.duplicates === 1 ? "" : "s"} skipped this week` : ""}{mail.last_error ? <b className="nx-mail-err"> · {mail.last_error}</b> : null}</>
          : <>Email not connected yet: the daily report emails will load here by themselves once the Gmail app password is set on Render.</>}</span>
        {mail.configured && <span className="nx-mail-actions">
          {mail.files?.length > 0 && <button type="button" className="nx-dl" onClick={() => setMailFiles((v) => !v)}>{mailFiles ? "Hide files" : `Files (${mail.files.length})`}</button>}
          {mail.files?.some((f) => f.status !== "imported") && <button type="button" className="nx-dl" onClick={() => checkMail(true)} disabled={mailBusy}>Try again</button>}
          <button type="button" className="nx-dl" onClick={() => checkMail(false)} disabled={mailBusy}>{mailBusy ? "Checking…" : "Check email now"}</button>
        </span>}
        {mailFiles && mail.files?.length > 0 && <ul className="nx-mail-files">
          {mail.files.map((f, i) => (
            <li key={i} className={`is-${f.status}`}>
              <b>{f.status === "imported" ? "✅ Loaded" : f.status === "not_report" ? "➖ Not a sales report" : "⚠ Couldn't read"}</b>
              <span>{hideNames(f.file_name)}{f.mail_at ? ` · email of ${new Date(f.mail_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}</span>
              {f.status === "imported" && f.result && <small>{[].concat(f.result).map((r) => `${r.day_from === r.day_to ? dateLabel(r.day_from) : `${dateLabel(r.day_from)} – ${dateLabel(r.day_to)}`} · ${num(r.sold)} items`).join(" · ")}</small>}
              {f.error && <small className="nx-mail-why">{hideNames(f.error)}</small>}
            </li>
          ))}
        </ul>}
      </div>}
      {error && <div className="nx-alert is-error">{error}</div>}
      {notice && <div className="nx-alert">{notice}</div>}
      {notYet && <div className="nx-alert is-wait">
        <span>⏳ {notYet.all ? <>{manage ? "Nothing uploaded" : "No sales in yet"} for {data.range.from === data.range.to ? dateLabel(data.range.from) : "these dates"} yet.</> : <>Some of these dates aren’t uploaded yet.</>} Sales are uploaded up to <b>{dateLabel(notYet.upTo)}</b>.{manage ? <> Upload the Transactions Log that covers {data.range.from === data.range.to && data.range.to === istToday() ? "today" : "these dates"} to see them.</> : " They'll show here once they come in."}</span>
        {notYet.all && <button type="button" className="nx-alert-btn" onClick={() => { setCustom({ from: notYet.upTo, to: notYet.upTo }); setPreset("custom"); }}>Show {dateLabel(notYet.upTo)}</button>}
      </div>}
      {data && !manage && !data.range.last && !data.range.totals_last && <div className="nx-alert">No sales yet. They’ll show here once they come in.</div>}
      {data && manage && !data.range.last && !data.range.totals_last && <div className="nx-alert">No sales yet. Upload a report from the scheduled report email (the Transactions Log CSV for day-by-day and hourly figures, and the Sales By Machine / Sales By Product PDFs) with <b>⬆ Upload report</b>. If the report has other machines too, only the machines named “Nutanix …” are kept.</div>}

      <section className="nx-card nx-strip">
        <div className="nx-pills">
          {[["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]].map(([v, l]) => <button key={v} type="button" className={period === v ? "is-on" : ""} onClick={() => setPeriod(v)}>{l}</button>)}
        </div>
        <span className="nx-strip-title">📊 {(() => {
          // Up to yesterday when it's uploaded; otherwise name the last uploaded day.
          const fresh = s?.to === addDays(istToday(), -1);
          if (period === "daily") return fresh ? "Yesterday's" : `${s?.to ? shortDay(s.to) : "Latest day"}`;
          const word = period === "weekly" ? "7 days" : "30 days";
          return fresh ? `Last ${word}'` : `${word} to ${s?.to ? shortDay(s.to) : "—"}`;
        })()} summary:</span>
        {!hasStrip ? <span className="nx-muted">{manage ? "Comes from the day-by-day (transactions) report, once it is uploaded." : "Shows once day-by-day sales are in."}</span> : <>
        <span>Sales <b>{inr(s?.sales)}</b></span>
        {s?.change != null && <span className={`nx-chip ${s.change >= 0 ? "is-up" : "is-down"}`}>{s.change >= 0 ? "↗" : "↘"} {s.change >= 0 ? "+" : ""}{s.change}%</span>}
        <span className="nx-sep">Txns <b>{num(s?.orders)}</b></span>
        <span className="nx-chip is-down">⚠ {num(s?.failed)} Failed</span>
        <span className="nx-sep">Machine: <b className="nx-green">{s?.machine ? `${s.machine.id}` : "—"}</b>{s?.machine && <small> {s.machine.name} ({num(s.machine.orders)})</small>}</span>
        <span className="nx-sep">Product: <b className="nx-green">{s?.product?.name || "—"}</b>{s?.product && <small> ({num(s.product.qty)})</small>}</span>
        <span className="nx-sep">🕑 Peak: <b className="nx-green">{hourLabel(s?.peak_hour)}</b></span>
        </>}
        <span className="nx-strip-dl">{dl("summary", "summary")}</span>
      </section>

      <div className="nx-kpis">
        <section className="nx-card nx-kpi">
          <span className="nx-kpi-icon"><Icon kind="bag" /></span>
          <div className="nx-kpi-main"><strong>{inr(t?.sales, 2)}</strong><span>Sales</span></div>
          <div className="nx-kpi-side">
            <strong>{inr(t?.avg_product, 2)}</strong><span>Avg product value</span>
            <strong>{t?.orders ? inr(t.avg_order, 2) : "—"}</strong><span>Avg order value</span>
          </div>
        </section>
        <section className="nx-card nx-kpi">
          <span className="nx-kpi-icon"><Icon kind="machine" /></span>
          <div className="nx-kpi-main"><strong>{num(t?.machines)}</strong><span>Total Machines</span></div>
          <div className="nx-kpi-side"><strong>{num(t?.units)}</strong><span>Items sold</span><strong>{t?.orders ? num(t.orders) : "—"}</strong><span>Orders</span></div>
        </section>
        <section className="nx-card nx-kpi">
          <span className="nx-kpi-icon"><Icon kind="machine" /></span>
          <div className="nx-kpi-main"><strong>{num(t?.active)}</strong><span>Active Machines</span></div>
          <div className="nx-kpi-main"><strong>{num(t?.inactive)}</strong><span>Inactive Machines</span></div>
        </section>
      </div>

      <section className="nx-card">
        <header className="nx-card-head">
          <h3>Sales Performance</h3>
          <div className="nx-pills is-small">
            <button type="button" className={chartView === "day" ? "is-on" : ""} onClick={() => setChartBy("day")} disabled={noDays} title={noDays ? "No day-by-day sales in these dates" : ""}>Date wise</button>
            <button type="button" className={chartView === "month" ? "is-on" : ""} onClick={() => setChartBy("month")}>Monthly</button>
          </div>
          {dl("performance", "sales performance")}
        </header>
        <div className="nx-chart">
          <ResponsiveContainer width="100%" height={380}>
            <BarChart data={chartRows} margin={{ top: 28, right: 12, left: 8, bottom: 4 }}>
              <CartesianGrid vertical={false} stroke="#26251f" />
              <XAxis dataKey="tick" tick={{ fontSize: 12, fill: "#9a937f" }} tickLine={false} axisLine={{ stroke: "#3a3628" }} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 12, fill: "#9a937f" }} tickLine={false} axisLine={false} width={70} />
              <Tooltip content={<ChartTip />} cursor={{ fill: "rgba(242,201,76,0.07)" }} />
              <Legend verticalAlign="top" align="right" iconType="square" wrapperStyle={{ fontSize: 13, paddingBottom: 8, color: "#c9c1aa" }} />
              <Bar dataKey="cash" name="Cash" stackId="s" fill={LIGHT} maxBarSize={56} isAnimationActive={false} />
              <Bar dataKey="cashless" name="Cashless" stackId="s" fill={BLUE} maxBarSize={56} isAnimationActive={false}>
                {!tooManyLabels && <LabelList dataKey="total" position="top" formatter={(v) => (v ? money(v) : "")} style={{ fontSize: 11, fill: "#f6e7b0", fontWeight: 600 }} />}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        {chartView === "month" && <p className="nx-note">The 12 months up to {data ? dateLabel(data.range.to) : "…"}.</p>}
        {totalsNote && <p className="nx-note">{totalsNote}</p>}
      </section>

      {manage && check && <section className="nx-card nx-check">
        <header className="nx-card-head nx-sbp-head">
          <h3>Check against the daily summary report <small>{dateLabel(check.from)} – {dateLabel(check.to)}</small></h3>
          <div className="nx-sbp-tools">
            {badDays.length > 0 && <div className="nx-pills is-small">
              <button type="button" className={!checkAll ? "is-on" : ""} onClick={() => setCheckAll(false)}>Days not matching</button>
              <button type="button" className={checkAll ? "is-on" : ""} onClick={() => setCheckAll(true)}>All days</button>
            </div>}
            {dl("check", "check against summary report")}
          </div>
        </header>
        <div className="nx-check-sum">
          <div><span>Summary report</span><b>{inr(check.report, 2)}</b></div>
          <div><span>Dashboard</span><b>{inr(check.ours, 2)}</b></div>
          <div className={Math.abs(check.ours - check.report) < 1 ? "is-ok" : "is-bad"}><span>Difference</span><b>{check.ours - check.report > 0 ? "+" : check.ours - check.report < 0 ? "−" : ""}{inr(Math.abs(check.ours - check.report), 2)}</b></div>
          <div className={badDays.length ? "is-bad" : "is-ok"}><span>Days</span><b>{badDays.length ? `⚠ ${badDays.length} of ${check.days.length} don’t match` : `✅ All ${check.days.length} match`}</b></div>
        </div>
        {checkRows.length > 0 && <div className="nx-table-wrap is-wide">
          <table className="nx-table">
            <thead><tr><th>Date</th>{check.locations.map((l) => <th key={l} className="is-num">{placeName(l)}</th>)}<th className="is-num">Report total</th><th className="is-num">Dashboard</th><th className="is-num">Difference</th><th>Note</th></tr></thead>
            <tbody>
              {checkRows.map((d) => (
                <tr key={d.date} className={Math.abs(d.diff) >= 1 ? "is-off" : ""}>
                  <td><b>{shortDay(d.date)}</b> <small className="nx-muted">{WEEKDAYS[weekdayOf(d.date)]}</small></td>
                  {check.locations.map((l) => <td key={l} className="is-num">{num(Math.round(d.locations[l] || 0))}</td>)}
                  <td className="is-num"><b>{num(Math.round(d.report))}</b></td>
                  <td className="is-num">{num(Math.round(d.ours))}</td>
                  <td className="is-num"><b className={Math.abs(d.diff) >= 1 ? "nx-off" : "nx-green"}>{d.diff > 0 ? "+" : d.diff < 0 ? "−" : ""}{num(Math.abs(Math.round(d.diff)))}</b></td>
                  <td>{checkNote(d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
        <p className="nx-note">The summary report is the day totals sent with the reports (Sales By Location (Days)). Days that say “not uploaded” need that day’s Transactions Log — upload it or let the email bring it.</p>
      </section>}

      <div className="nx-row is-two">
        <section className="nx-card">
          <header className="nx-card-head"><h3>Payment Methods <small>{payments.length ? `${methodName(payments[0].method)} ${pct(payments[0].sales, payTotal)}` : ""}</small></h3>{dl("payments", "payment methods")}</header>
          {!payments.length ? <p className="nx-empty-card">How each sale was paid (UPI, Vend Tokens, Pluxee card) comes from the Payment Gateway column of the Transactions Log.</p> : <div className="nx-pay">
            <ResponsiveContainer width="100%" height={250}>
              <PieChart>
                <Tooltip {...TIP} formatter={(v, n) => [`${inr(v, 2)} (${pct(v, payTotal)})`, n]} />
                <Pie data={payPie} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="88%" minAngle={5} paddingAngle={1} stroke="#141416" strokeWidth={2} isAnimationActive={false}>
                  {payPie.map((p) => <Cell key={p.name} fill={p.fill} />)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="nx-pay-list">
              {payments.map((m) => (
                <div key={m.method} className="nx-pay-item">
                  <i style={{ background: methodColor(m.method) }} />
                  <div className="nx-pay-main">
                    <div><b>{methodName(m.method)}</b><span>{inr(m.sales, 2)}</span></div>
                    <span className="nx-share-bar"><i style={{ width: `${Math.max(1.5, (m.sales / (payments[0].sales || 1)) * 100)}%`, background: methodColor(m.method) }} /></span>
                    <small>{pct(m.sales, payTotal)} · {num(m.orders)} {m.orders === 1 ? "order" : "orders"} · {num(m.units)} {m.units === 1 ? "item" : "items"}</small>
                  </div>
                </div>
              ))}
            </div>
          </div>}
        </section>
        <section className="nx-card nx-table-card">
          <header className="nx-card-head"><h3>Payment Methods by Day <small>₹</small></h3>{dl("payDays", "payments by day")}</header>
          {!payDays.length ? <p className="nx-empty-card">Day-by-day payments come from the Transactions Log.</p> : (
            <div className="nx-table-wrap nx-pay-days">
              <table className="nx-table">
                <thead><tr><th>Date</th>{payMethods.map((m) => <th key={m} className="is-num">{methodName(m)}</th>)}<th className="is-num">Total</th></tr></thead>
                <tbody>
                  {payDays.map((d) => {
                    const cells = payMethods.map((m) => payDay.get(`${d}|${m}`)?.sales || 0);
                    return <tr key={d}><td><b>{shortDay(d)}</b> <small className="nx-muted">{WEEKDAYS[weekdayOf(d)]}</small></td>{cells.map((v, i) => <td key={payMethods[i]} className="is-num">{v ? num(Math.round(v)) : "–"}</td>)}<td className="is-num"><b>{num(Math.round(cells.reduce((x, v) => x + v, 0)))}</b></td></tr>;
                  })}
                </tbody>
                <tfoot><tr><td><b>Total</b></td>{payments.map((m) => <td key={m.method} className="is-num"><b>{num(Math.round(m.sales))}</b></td>)}<td className="is-num"><b>{num(Math.round(payTotal))}</b></td></tr></tfoot>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="nx-card">
        <header className="nx-card-head"><h3>Sales by Machine <small>{!anyCash && sold.length ? "all cashless · " : ""}{data ? (data.range.from === data.range.to ? dateLabel(data.range.from) : `${dateLabel(data.range.from)} – ${dateLabel(data.range.to)}`) : ""}</small></h3>{dl("byMachine", "sales by machine")}</header>
        <div className="nx-table-wrap is-wide">
          <table className="nx-table nx-sbm">
            <thead>
              <tr>
                <th>#</th><th>Machine ID</th><th>Machine Name</th><th>Location</th><th>Supervisor</th>
                <th className="is-num">Quantity</th>{anyCash && <><th className="is-num">Cash Qty</th><th className="is-num">Cashless Qty</th></>}
                <th className="is-num">Total Sales(₹)</th>{anyCash && <><th className="is-num">Cash Sales</th><th className="is-num">Cashless Sales</th></>}<th>Share</th>
              </tr>
            </thead>
            <tbody>
              {sold.length ? sold.map((m, i) => (
                <tr key={m.id}>
                  <td className="nx-rank">{i + 1}</td>
                  <td><b className="nx-gold">{m.id}</b></td>
                  <td className="nx-sbm-name">{m.name}</td>
                  <td>{m.location || (/pune/i.test(m.name) ? "Pune" : "Bangalore")}</td>
                  <td>{m.supervisor || "—"}</td>
                  <td className="is-num">{num(m.units)}</td>
                  {anyCash && <><td className="is-num">{num(m.cash_qty)}</td>
                  <td className="is-num">{num(m.cashless_qty)}</td></>}
                  <td className="is-num"><b>{num(Math.round(m.sales))}</b></td>
                  {anyCash && <><td className="is-num">{num(Math.round(m.cash))}</td>
                  <td className="is-num">{num(Math.round(m.cashless))}</td></>}
                  <td className="nx-share"><span className="nx-share-bar"><i style={{ width: `${Math.max(2, (m.sales / soldMax) * 100)}%` }} /></span><small>{pct(m.sales, t?.sales || 0)}</small></td>
                </tr>
              )) : <tr><td colSpan={anyCash ? 12 : 8} className="nx-empty">No sales in these dates</td></tr>}
            </tbody>
            {sold.length > 0 && <tfoot>
              <tr>
                <td /><td colSpan={4}><b>All {sold.length} machines</b></td>
                <td className="is-num"><b>{num(sum("units"))}</b></td>
                {anyCash && <><td className="is-num"><b>{num(sum("cash_qty"))}</b></td>
                <td className="is-num"><b>{num(sum("cashless_qty"))}</b></td></>}
                <td className="is-num"><b>{num(Math.round(sum("sales")))}</b></td>
                {anyCash && <><td className="is-num"><b>{num(Math.round(sum("cash")))}</b></td>
                <td className="is-num"><b>{num(Math.round(sum("cashless")))}</b></td></>}
                <td />
              </tr>
            </tfoot>}
          </table>
        </div>
      </section>

      <div className="nx-row">
        <TopTable
          title="Top Selling Machines"
          columns={[{ label: "Machine ID", value: (m) => m.id }, { label: "Name", value: (m) => m.name }, { label: "Revenue(₹)", value: (m) => money(m.sales), num: true }]}
          rows={more.machines ? machines : machines.slice(0, 5)}
          empty="No sales in these dates"
          more={machines.length > 5 ? "View More Machines" : ""}
          showing={more.machines}
          onMore={() => setMore((m) => ({ ...m, machines: !m.machines }))}
          download={dl("topMachines", "top machines")}
        />
        <TopTable
          title="Top Selling Products"
          columns={productColumns}
          rows={more.products ? products.slice(0, 20) : products.slice(0, 5)}
          empty={t?.sales ? "Product sales come from the Transactions Log" : "No sales in these dates"}
          more={products.length > 5 ? "View Top 20 Products" : ""}
          showing={more.products}
          onMore={() => setMore((m) => ({ ...m, products: !m.products }))}
          download={dl("topProducts", "top products")}
        />
        <section className="nx-card">
          <header className="nx-card-head"><h3>Machine Performance</h3>{dl("machinePerf", "machine performance")}</header>
          {okOrders + failOrders === 0 ? <p className="nx-empty-card">Successful and failed vends come from the Transactions Log.</p> : <>
          <ResponsiveContainer width="100%" height={330}>
            <PieChart>
              <Legend verticalAlign="top" iconType="rect" wrapperStyle={{ fontSize: 13 }} />
              <Tooltip {...TIP} formatter={(v, n) => [`${num(v)} orders (${pct(v, okOrders + failOrders)})`, n]} />
              <Pie data={perf} dataKey="value" nameKey="name" startAngle={90} endAngle={-270} outerRadius="85%" stroke="#141416" strokeWidth={2} isAnimationActive={false}
                label={({ value, cx, cy, midAngle, outerRadius }) => {
                  const r = outerRadius * 0.6;
                  const x = cx + r * Math.cos((-midAngle * Math.PI) / 180);
                  const y = cy + r * Math.sin((-midAngle * Math.PI) / 180);
                  return <text x={x} y={y} textAnchor="middle" fontSize={13} fontWeight={700} fill={value === failOrders ? "#f6f1e3" : "#0a0a0b"}>{pct(value, okOrders + failOrders)}</text>;
                }} labelLine={false}>
                {perf.map((p) => <Cell key={p.name} fill={p.fill} />)}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <p className="nx-note">{num(okOrders)} orders vended · {num(failOrders)} failed</p>
          </>}
        </section>
      </div>

      <div className="nx-row">
        <section className="nx-card">
          <header className="nx-card-head"><h3>Beverages vs Snacks</h3>{dl("kinds", "beverages vs snacks")}</header>
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Tooltip {...TIP} formatter={(v, n) => [`${inr(v, 2)} (${pct(v, kindTotal)})`, n]} />
              <Pie data={kindPie} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="85%" stroke="#141416" strokeWidth={2} isAnimationActive={false}>
                {kindPie.map((p) => <Cell key={p.name} fill={p.fill} />)}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="nx-kinds">
            {kindKeys.map((k) => (
              <div key={k} className="nx-kind">
                <i style={{ background: kindColor[k] }} />
                <div><b>{KIND[k]}</b><span>{inr(kinds?.[k].sales, 2)} · {pct(kinds?.[k].sales || 0, kindTotal)}</span><small>{num(kinds?.[k].units)} items{kinds?.[k].products ? ` · ${num(kinds[k].products)} products` : ""}</small></div>
              </div>
            ))}
          </div>
          <p className="nx-note">{data?.kinds_by === "machine"
            ? "By machine type, from its name (“Beverage Machine”, “Snack Machine”, CVM, SVM)."
            : "By product: from its name (juice, milkshake, cold coffee, soda… are beverages), or set in Sales by Product."}</p>
        </section>
        <TopTable
          title="Top Selling Beverages"
          columns={productColumns}
          rows={more.beverage ? beverages.slice(0, 15) : beverages.slice(0, 5)}
          empty={t?.sales ? "Product sales come from the Transactions Log" : "No beverages sold in these dates"}
          more={beverages.length > 5 ? "View Top 15 Beverages" : ""}
          showing={more.beverage}
          onMore={() => setMore((m) => ({ ...m, beverage: !m.beverage }))}
          download={dl("beverages", "top beverages")}
        />
        <TopTable
          title="Top Selling Snacks"
          columns={productColumns}
          rows={more.snack ? snacks.slice(0, 15) : snacks.slice(0, 5)}
          empty={t?.sales ? "Product sales come from the Transactions Log" : "No snacks sold in these dates"}
          more={snacks.length > 5 ? "View Top 15 Snacks" : ""}
          showing={more.snack}
          onMore={() => setMore((m) => ({ ...m, snack: !m.snack }))}
          download={dl("snacks", "top snacks")}
        />
      </div>

      <section className="nx-card">
        <header className="nx-card-head nx-sbp-head">
          <h3>Peak Hours <small>{hasHours && peakHour ? `busiest: ${hourLabel(peakHour.hour)}` : ""}</small></h3>
          <div className="nx-sbp-tools">{hasHours && peakPills}{dl("peakHours", "peak hours")}</div>
        </header>
        {!hasHours ? <p className="nx-empty-card">{manage ? "Peak hours come from the time of each sale, in the Transactions Log (CSV). Upload it to see the busiest hours, day by day." : "Peak hours show once day-by-day sales are in."}</p> : <>
          <ResponsiveContainer width="100%" height={230}>
            <BarChart data={hourBars} margin={{ top: 22, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#2a2723" />
              <XAxis dataKey="label" tick={{ fill: "#c9c1aa", fontSize: 12 }} axisLine={{ stroke: "#3a352c" }} tickLine={false} />
              <YAxis tick={{ fill: "#8f8774", fontSize: 11 }} axisLine={false} tickLine={false} width={pm === "sales" ? 64 : 40} tickFormatter={(v) => (pm === "sales" ? `₹${num(Math.round(v))}` : num(v))} />
              <Tooltip cursor={{ fill: "rgba(242,201,76,0.06)" }} {...TIP} formatter={(v) => [pmShow(v), pm === "sales" ? "Sales" : "Orders"]} labelFormatter={(_, p) => (p?.[0] ? hourLabel(p[0].payload.hour) : "")} />
              <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {hourBars.map((h) => <Cell key={h.hour} fill={h.hour === peakHour?.hour ? BLUE : LIGHT} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <h4 className="nx-subhead">Day by day</h4>
          <div className="nx-table-wrap is-wide">
            <table className="nx-table nx-grid nx-heat">
              <thead>
                <tr><th className="nx-sticky">Day</th>{hourCols.map((h) => <th key={h} className="is-num">{shortHour(h)}</th>)}<th className="is-num">Peak hour</th></tr>
              </thead>
              <tbody>
                {hourDays.map((d) => {
                  const cells = hourCols.map((h) => dayHour.get(`${d}|${h}`)?.[pm] || 0);
                  const best = cells.indexOf(Math.max(...cells));
                  return (
                    <tr key={d}>
                      <td className="nx-sticky"><b>{shortDay(d)}</b><small>{WEEKDAYS[weekdayOf(d)]}</small></td>
                      {cells.map((v, i) => <td key={hourCols[i]} className={`is-num${i === best && v ? " is-peak" : ""}`} style={v ? { "--heat": `rgba(242,201,76,${0.05 + 0.55 * (v / heatMax)})`, background: `rgba(242,201,76,${0.05 + 0.55 * (v / heatMax)})` } : undefined} title={`${dateLabel(d)} · ${hourLabel(hourCols[i])}: ${pmShow(v)}`}>{v ? (pm === "sales" ? num(Math.round(v)) : num(v)) : "–"}</td>)}
                      <td className="is-num"><b className="nx-gold">{cells[best] ? hourLabel(hourCols[best]) : "—"}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>}
      </section>

      <div className="nx-row is-two">
        <section className="nx-card">
          <header className="nx-card-head nx-sbp-head">
            <h3>Peak Days <small>{salesDays.length && bestWeekday.value ? `busiest: ${bestWeekday.name}` : ""}</small></h3>
            <div className="nx-sbp-tools">{salesDays.length > 0 && peakPills}{dl("peakDays", "peak days")}</div>
          </header>
          {!salesDays.length ? <p className="nx-empty-card">Peak days come from day-by-day sales, in the Transactions Log (CSV).</p> : <>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={weekdays} margin={{ top: 22, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#2a2723" />
                <XAxis dataKey="name" tick={{ fill: "#c9c1aa", fontSize: 12 }} axisLine={{ stroke: "#3a352c" }} tickLine={false} />
                <YAxis tick={{ fill: "#8f8774", fontSize: 11 }} axisLine={false} tickLine={false} width={pm === "sales" ? 64 : 40} tickFormatter={(v) => (pm === "sales" ? `₹${num(Math.round(v))}` : num(Math.round(v)))} />
                <Tooltip cursor={{ fill: "rgba(242,201,76,0.06)" }} {...TIP} formatter={(v, _, p) => [`${pmShow(Math.round(v))} a day (${p.payload.days} ${p.payload.days === 1 ? "day" : "days"})`, "Average"]} />
                <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {weekdays.map((w) => <Cell key={w.name} fill={w.name === bestWeekday.name ? BLUE : LIGHT} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <p className="nx-note">Average {pm === "sales" ? "sales" : "orders"} on each day of the week, in these dates.</p>
          </>}
        </section>
        <section className="nx-card nx-table-card">
          <header className="nx-card-head"><h3>Busiest Days</h3>{dl("busiest", "busiest days")}</header>
          {!topDays.length ? <p className="nx-empty-card">Day-by-day sales come from the Transactions Log (CSV).</p> : (
            <div className="nx-table-wrap">
              <table className="nx-table">
                <thead><tr><th>#</th><th>Date</th><th>Day</th><th className="is-num">Orders</th><th className="is-num">Sales(₹)</th></tr></thead>
                <tbody>
                  {topDays.map((d, i) => (
                    <tr key={d.date}><td className="nx-rank">{i + 1}</td><td><b className={i === 0 ? "nx-gold" : ""}>{dateLabel(d.date)}</b></td><td>{WEEKDAYS[weekdayOf(d.date)]}</td><td className="is-num">{num(d.orders)}</td><td className="is-num"><b>{num(Math.round(d.total))}</b></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {(beverages.length > 0 || snacks.length > 0) && <section className="nx-card">
        <header className="nx-card-head nx-sbp-head">
          <h3>Top 15 Beverages &amp; Snacks {topView === "day" ? "date wise" : "month wise"} <small>{topMeasure === "sales" ? "Revenue (₹)" : "Quantity sold"}</small></h3>
          <div className="nx-sbp-tools">
            <div className="nx-pills is-small">
              <button type="button" className={topMeasure === "sales" ? "is-on" : ""} onClick={() => setTopMeasure("sales")}>₹ Sales</button>
              <button type="button" className={topMeasure === "qty" ? "is-on" : ""} onClick={() => setTopMeasure("qty")}>Quantity</button>
            </div>
            <div className="nx-pills is-small">
              <button type="button" className={topView === "day" ? "is-on" : ""} onClick={() => setTopBy("day")} disabled={noDays} title={noDays ? "No day-by-day sales in these dates" : ""}>Date wise</button>
              <button type="button" className={topView === "month" ? "is-on" : ""} onClick={() => setTopBy("month")}>Monthly</button>
            </div>
            {dl("top15", "top 15 beverages and snacks")}
          </div>
        </header>
        {[["Beverages", beverages.slice(0, 15)], ["Snacks", snacks.slice(0, 15)]].map(([title, list]) => {
          const max = Math.max(1, ...list.flatMap((p) => topCols.map((c) => topValues(p)[c] || 0)));
          return (
            <div key={title} className="nx-top15">
              <h4>Top 15 {title}</h4>
              <div className="nx-table-wrap is-wide">
                <table className="nx-table nx-grid">
                  <thead>
                    <tr>
                      <th className="nx-sticky">#  {title.slice(0, -1)}</th>
                      {topCols.map((c) => <th key={c} className="is-num">{topView === "day" ? shortDay(c) : monthLabel(c)}</th>)}
                      <th className="is-num">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.length ? list.map((p, i) => {
                      const values = topValues(p);
                      const total = topCols.reduce((x, c) => x + (values[c] || 0), 0);
                      return (
                        <tr key={p.key}>
                          <td className="nx-sticky"><b>{i + 1}. {p.name}</b>{p.brand && <small>{p.brand}</small>}</td>
                          {topCols.map((c) => {
                            const v = values[c] || 0;
                            return <td key={c} className="is-num" style={v ? { "--heat": `rgba(242,201,76,${0.04 + 0.3 * (v / max)})`, background: `rgba(242,201,76,${0.04 + 0.3 * (v / max)})` } : undefined} title={`${p.name} · ${topView === "day" ? dateLabel(c) : monthLabel(c)}: ${topMeasure === "sales" ? inr(v, 2) : `${num(v)} sold`}`}>{topShow(v)}</td>;
                          })}
                          <td className="is-num"><b>{topShow(total)}</b></td>
                        </tr>
                      );
                    }) : <tr><td colSpan={topCols.length + 2} className="nx-empty">No {title.toLowerCase()} sold in these dates</td></tr>}
                  </tbody>
                  {list.length > 0 && <tfoot>
                    <tr>
                      <td className="nx-sticky"><b>Top 15 together</b></td>
                      {topCols.map((c) => <td key={c} className="is-num"><b>{topShow(list.reduce((x, p) => x + (topValues(p)[c] || 0), 0))}</b></td>)}
                      <td className="is-num"><b>{topShow(list.reduce((x, p) => x + topCols.reduce((y, c) => y + (topValues(p)[c] || 0), 0), 0))}</b></td>
                    </tr>
                  </tfoot>}
                </table>
              </div>
            </div>
          );
        })}
        {noDays && <p className="nx-note">Only month totals in these dates (Sales By Product report), so it shows month wise. Date wise fills in once day-by-day sales are in.</p>}
      </section>}

      {products.length > 0 && <section className="nx-card">
        <header className="nx-card-head nx-sbp-head">
          <h3>Sales by Product <small>{num(products.length)} products · {inr(productSales, 2)}</small></h3>
          <div className="nx-sbp-tools">
            <input type="search" className="nx-find" placeholder="Find a product, brand or code" value={productFind} onChange={(e) => setProductFind(e.target.value)} />
            <div className="nx-pills is-small">
              {[["all", "All"], ["beverage", "Beverages"], ["snack", "Snacks"]].map(([v, l]) => <button key={v} type="button" className={productKind === v ? "is-on" : ""} onClick={() => setProductKind(v)}>{l}</button>)}
            </div>
            {dl("allProducts", "sales by product")}
          </div>
        </header>
        <div className="nx-table-wrap is-wide">
          <table className="nx-table nx-sbm nx-sbp">
            <thead>
              <tr><th>#</th><th>Product</th><th>Brand</th><th>Code</th><th>Type</th><th className="is-num">Price(₹)</th><th className="is-num">Quantity</th><th className="is-num">Total Sales(₹)</th><th>Share</th></tr>
            </thead>
            <tbody>
              {productShown.length ? productShown.map((p) => (
                <tr key={`${p.kind}|${p.key}`}>
                  <td className="nx-rank">{products.indexOf(p) + 1}</td>
                  <td className="nx-sbm-name">{p.name}</td>
                  <td>{p.brand || "—"}</td>
                  <td className="nx-muted">{p.code || "—"}</td>
                  <td>
                    {manage ? <select className={`nx-type is-${p.kind}`} value={p.kind} onChange={(e) => setProductType(p.key, e.target.value)} title={p.kind_set ? "Set by hand" : "From the product's name"}>
                      <option value="beverage">Beverage</option>
                      <option value="snack">Snack</option>
                    </select> : <span className={`nx-type is-${p.kind}`}>{p.kind === "beverage" ? "Beverage" : "Snack"}</span>}
                  </td>
                  <td className="is-num">{p.price ? num(p.price) : "—"}</td>
                  <td className="is-num">{num(p.units)}</td>
                  <td className="is-num"><b>{num(Math.round(p.sales))}</b></td>
                  <td className="nx-share"><span className="nx-share-bar"><i style={{ width: `${Math.max(2, (p.sales / productMax) * 100)}%` }} /></span><small>{pct(p.sales, productSales)}</small></td>
                </tr>
              )) : <tr><td colSpan={9} className="nx-empty">No product matches</td></tr>}
            </tbody>
          </table>
        </div>
        {productRows.length > 25 && <button type="button" className="nx-more" onClick={() => setAllProducts((v) => !v)}>{allProducts ? "Show top 25" : `Show all ${num(productRows.length)} products`}</button>}
        {data?.product_periods?.length > 0 && <p className="nx-note">From the Sales By Product report ({data.product_periods.map((p) => (p.from.slice(0, 7) === p.to.slice(0, 7) && p.from.endsWith("-01") ? monthLabel(p.from.slice(0, 7)) : `${dateLabel(p.from)} – ${dateLabel(p.to)}`)).join(", ")}): all Nutanix machines together.</p>}
      </section>}

      <section className="nx-card">
        <header className="nx-card-head">
          <h3>Machines {gridView === "day" ? "date wise" : "month wise"} <small>Revenue (₹)</small></h3>
          <div className="nx-pills is-small">
            <button type="button" className={gridView === "day" ? "is-on" : ""} onClick={() => setGridBy("day")} disabled={noDays}>Date wise</button>
            <button type="button" className={gridView === "month" ? "is-on" : ""} onClick={() => setGridBy("month")}>Monthly</button>
          </div>
          {dl("machineGrid", "machines by date")}
        </header>
        <div className="nx-table-wrap is-wide">
          <table className="nx-table nx-grid">
            <thead>
              <tr>
                <th className="nx-sticky">Machine</th>
                {gridCols.map((c) => <th key={c} className="is-num">{gridView === "day" ? shortDay(c) : monthLabel(c)}</th>)}
                <th className="is-num">Total</th>
              </tr>
            </thead>
            <tbody>
              {gridRows.length ? gridRows.map((m) => {
                const values = gridView === "day" ? m.days : m.months;
                const total = gridCols.reduce((sum, c) => sum + (values[c] || 0), 0);
                return (
                  <tr key={m.id}>
                    <td className="nx-sticky"><b>{m.id}</b><small>{m.name}</small></td>
                    {gridCols.map((c) => {
                      const v = values[c] || 0;
                      return <td key={c} className="is-num" style={v ? { "--heat": `rgba(242,201,76,${0.04 + 0.3 * (v / gridMax)})`, background: `rgba(242,201,76,${0.04 + 0.3 * (v / gridMax)})` } : undefined} title={`${m.name} · ${gridView === "day" ? dateLabel(c) : monthLabel(c)}: ${inr(v, 2)}`}>{v ? num(Math.round(v)) : "–"}</td>;
                    })}
                    <td className="is-num"><b>{num(Math.round(total))}</b></td>
                  </tr>
                );
              }) : <tr><td colSpan={gridCols.length + 2} className="nx-empty">No sales in these dates</td></tr>}
            </tbody>
            {gridRows.length > 0 && <tfoot>
              <tr>
                <td className="nx-sticky"><b>All machines</b></td>
                {gridCols.map((c) => <td key={c} className="is-num"><b>{num(Math.round(gridRows.reduce((sum, m) => sum + ((gridView === "day" ? m.days : m.months)[c] || 0), 0)))}</b></td>)}
                <td className="is-num"><b>{num(Math.round(gridRows.reduce((sum, m) => sum + gridCols.reduce((x, c) => x + ((gridView === "day" ? m.days : m.months)[c] || 0), 0), 0)))}</b></td>
              </tr>
            </tfoot>}
          </table>
        </div>
      </section>

      {manage && data?.uploads?.length > 0 && <p className="nx-uploads">
        Last upload: {data.uploads[0].report === "sales_by_location" ? "Sales By Location (Days)" : data.uploads[0].report === "sales_by_product" ? "Sales By Product" : data.uploads[0].report === "sales_by_machine" ? "Sales By Machine" : "Transactions"} · {hideNames(data.uploads[0].file_name) || "report"} ({data.uploads[0].day_from === data.uploads[0].day_to ? dateLabel(data.uploads[0].day_from) : `${dateLabel(data.uploads[0].day_from)} – ${dateLabel(data.uploads[0].day_to)}`}) by {hideNames(data.uploads[0].uploaded_by) || "—"}, {new Date(data.uploads[0].uploaded_at).toLocaleString("en-IN")}
        {data.range.last && <> · Day-by-day sales up to {dateLabel(data.range.last)}</>}
        {data.range.totals_last && <> · Machine totals up to {dateLabel(data.range.totals_last)}</>}
      </p>}
    </div>
  );
}
