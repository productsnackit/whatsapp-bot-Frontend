import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";

/* Direct Supply → 🏢 Company shops: one card per company. Open a company to manage
   • its admins' logins: make a login, reset or set the password, switch off, delete;
   • what it can order: everything, or only the ticked categories (Pantry & Food / Office Supplies).
   The company sees only those categories in its shop (/?shop and its order link).
   Server side: shopAccess.js and clientPortal.js. */

const API = axios.create({ baseURL: "https://whatsapp-bot-backend-b3nb.onrender.com" });
const when = (value) => (value ? new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "Never");
const showPhone = (phone) => String(phone || "").replace(/^91(?=\d{10}$)/, "");
const SECTION_LABEL = { pantry: "🍽️ Pantry & Food", office: "💼 Office Supplies", other: "📦 Other items" };

function Credentials({ shown, shopUrl, onDone }) {
  const [copied, setCopied] = useState(false);
  const message = `Hi ${shown.name}, here is your Snackit login to order for ${shown.company}:\n\n🔗 ${shopUrl}\n👤 Username: ${shown.username}\n🔑 Password: ${shown.password}\n\nOpen the link, log in, add items to the cart and place your order. You can change the password after logging in (Account).`;
  return (
    <div className="cl-cred">
      <div>
        <b>Login for {shown.name} · {shown.company}</b>
        <span>Username <code>{shown.username}</code> · Password <code>{shown.password}</code></span>
        <small>The password is shown only now. Send it to them, or set a new one later.</small>
      </div>
      <div className="cl-cred-actions">
        <button type="button" className="audit-btn" onClick={() => { navigator.clipboard?.writeText(message); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied ✓" : "Copy message"}</button>
        <a className="audit-btn" href={`https://wa.me/${shown.phone || ""}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Send on WhatsApp</a>
        <button type="button" className="audit-btn" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

function CompanyPanel({ company, categories, logins, headers, shopUrl, onChanged, onClose }) {
  const [draft, setDraft] = useState({ name: "", phone: "" });
  const [shown, setShown] = useState(null);
  const [setting, setSetting] = useState(null); // login id whose password is being typed
  const [newPassword, setNewPassword] = useState("");
  const [all, setAll] = useState(!Array.isArray(company.shop_categories));
  const [picked, setPicked] = useState(() => new Set(company.shop_categories || categories.map((c) => c.category)));
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const mine = logins.filter((login) => login.company_id === company.id);
  const sections = useMemo(() => {
    const map = new Map();
    for (const row of categories) map.set(row.section, [...(map.get(row.section) || []), row]);
    return ["pantry", "office", "other"].filter((key) => map.has(key)).map((key) => [key, map.get(key)]);
  }, [categories]);

  const run = async (action) => {
    setError("");
    setSaved("");
    setBusy(true);
    try { return await action(); } catch (err) { setError(err.response?.data?.error || "Something went wrong"); return null; } finally { setBusy(false); }
  };
  const create = (event) => {
    event.preventDefault();
    run(async () => {
      const response = await API.post("/supply/client-users", { company_id: company.id, ...draft }, { headers });
      setShown({ ...response.data.credentials, name: draft.name, phone: response.data.login.phone, company: company.name });
      setDraft({ name: "", phone: "" });
      await onChanged();
    });
  };
  const reset = (login) => window.confirm(`Make a new random password for ${login.name}? The old one stops working.`) && run(async () => {
    const response = await API.post(`/supply/client-users/${login.id}/reset-password`, {}, { headers });
    setShown({ ...response.data.credentials, name: login.name, phone: login.phone, company: company.name });
  });
  const setPassword = (login) => run(async () => {
    const response = await API.post(`/supply/client-users/${login.id}/set-password`, { password: newPassword }, { headers });
    setShown({ ...response.data.credentials, name: login.name, phone: login.phone, company: company.name });
    setSetting(null);
    setNewPassword("");
  });
  const toggle = (login) => run(async () => { await API.patch(`/supply/client-users/${login.id}`, { active: !login.active }, { headers }); await onChanged(); });
  const remove = (login) => window.confirm(`Delete the login ${login.username} (${login.name})? They won't be able to log in. Their orders stay.`) && run(async () => { await API.delete(`/supply/client-users/${login.id}`, { headers }); await onChanged(); });
  const flip = (names, on) => setPicked((current) => { const next = new Set(current); for (const name of names) { if (on) next.add(name); else next.delete(name); } return next; });
  const saveAccess = () => run(async () => {
    if (!all && !picked.size) throw { response: { data: { error: "Tick at least one category, or choose Everything." } } };
    await API.patch(`/supply/companies/${company.id}/shop-access`, { categories: all ? null : [...picked] }, { headers });
    await onChanged();
    setSaved(all ? "Saved · they can order everything" : `Saved · they can order ${picked.size} categor${picked.size === 1 ? "y" : "ies"}`);
  });

  return (
    <section className="cs-panel">
      <header className="cs-panel-head">
        <div><small>Company shop</small><h3>🏢 {company.name}</h3></div>
        <button type="button" className="audit-btn" onClick={onClose}>✕ Close</button>
      </header>
      {error && <div className="audit-error">{error}</div>}

      <div className="cs-panel-grid">
        <div className="cs-block">
          <h4>🔐 Logins & passwords</h4>
          <p className="cs-muted">Each admin logs in at <code>{shopUrl}</code> and sees only {company.name}'s shop and orders.</p>
          {shown && <Credentials shown={shown} shopUrl={shopUrl} onDone={() => setShown(null)} />}
          {!mine.length && <p className="cs-muted">No login yet. Add the admin below.</p>}
          {mine.map((login) => (
            <div key={login.id} className={`cs-login ${login.active ? "" : "is-off"}`}>
              <div className="cs-login-main">
                <b>{login.name}</b>
                <span><code>{login.username}</code>{showPhone(login.phone) ? ` · ${showPhone(login.phone)}` : ""}</span>
                <small>Last login: {when(login.last_login_at)}</small>
              </div>
              <div className="cs-login-actions">
                <button type="button" className={`cl-status ${login.active ? "is-on" : ""}`} disabled={busy} onClick={() => toggle(login)}>{login.active ? "Active" : "Switched off"}</button>
                <button type="button" className="audit-btn" disabled={busy} onClick={() => { setSetting(setting === login.id ? null : login.id); setNewPassword(""); }}>Set password</button>
                <button type="button" className="audit-btn" disabled={busy} onClick={() => reset(login)}>Random password</button>
                <button type="button" className="audit-link-danger" disabled={busy} onClick={() => remove(login)}>Delete</button>
              </div>
              {setting === login.id && (
                <form className="cs-setpass" onSubmit={(event) => { event.preventDefault(); setPassword(login); }}>
                  <input type="text" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="New password (8+ characters)" minLength={8} autoFocus autoComplete="new-password" />
                  <button type="submit" className="audit-btn primary" disabled={busy || newPassword.length < 8}>Save password</button>
                </form>
              )}
            </div>
          ))}
          <form className="cs-add" onSubmit={create}>
            <input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Admin's name" required />
            <input value={draft.phone} onChange={(event) => setDraft((current) => ({ ...current, phone: event.target.value }))} placeholder="WhatsApp number (optional)" inputMode="tel" />
            <button type="submit" className="audit-btn primary" disabled={busy}>+ Add login</button>
          </form>
        </div>

        <div className="cs-block">
          <h4>🛒 What {company.name} can order</h4>
          <div className="cs-seg">
            <button type="button" className={all ? "is-on" : ""} onClick={() => setAll(true)}>Everything</button>
            <button type="button" className={!all ? "is-on" : ""} onClick={() => setAll(false)}>Only some categories</button>
          </div>
          {all ? <p className="cs-muted">They see every item in the shop: Pantry & Food and Office Supplies.</p> : sections.map(([section, rows]) => {
            const names = rows.map((row) => row.category);
            const on = names.filter((name) => picked.has(name)).length;
            return (
              <div key={section} className="cs-section">
                <div className="cs-section-head">
                  <b>{SECTION_LABEL[section] || section}</b>
                  <small>{on} of {names.length}</small>
                  <button type="button" className="cs-link" onClick={() => flip(names, on < names.length)}>{on < names.length ? "Tick all" : "Untick all"}</button>
                </div>
                <div className="cs-cats">
                  {rows.map((row) => (
                    <label key={row.category} className={picked.has(row.category) ? "is-on" : ""}>
                      <input type="checkbox" checked={picked.has(row.category)} onChange={(event) => flip([row.category], event.target.checked)} />
                      <span>{row.category}</span><em>{row.items}</em>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
          <div className="cs-save">
            <button type="button" className="audit-btn primary" disabled={busy} onClick={saveAccess}>Save what they can order</button>
            {saved && <span className="cs-saved">✓ {saved}</span>}
          </div>
        </div>
      </div>
    </section>
  );
}

export default function CompanyShops({ headers }) {
  const [data, setData] = useState(null);
  const [logins, setLogins] = useState([]);
  const [base, setBase] = useState(window.location.origin);
  const [openId, setOpenId] = useState(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const shopUrl = `${base.replace(/\/$/, "")}/?shop`;

  const load = useCallback(async () => {
    try {
      const [shops, users] = await Promise.all([API.get("/supply/shop-companies", { headers }), API.get("/supply/client-users", { headers })]);
      setData(shops.data);
      setLogins(users.data);
      setError("");
    } catch (err) {
      setError(err.response?.data?.error || "Could not load the company shops");
    }
  }, [headers]);
  useEffect(() => {
    const timer = setTimeout(load, 0);
    API.get("/supply/seller", { headers }).then((response) => { if (response.data.public_url) setBase(response.data.public_url); }).catch(() => {});
    return () => clearTimeout(timer);
  }, [load, headers]);

  if (error && !data) return <div className="audit-error">{error}</div>;
  if (!data) return <p className="audit-empty">Loading company shops…</p>;
  const totalCats = data.categories.length;
  const q = query.trim().toLowerCase();
  const companies = data.companies.filter((company) => company.active !== false && (!q || company.name.toLowerCase().includes(q)));
  const open = data.companies.find((company) => company.id === openId);

  return (
    <div className="cs">
      <div className="cs-top">
        <div>
          <h3>🏢 Company shops</h3>
          <p>Every company has its own shop at <a href={shopUrl} target="_blank" rel="noreferrer">{shopUrl}</a>. Its admins log in with their own username and password and see only their company's items and orders. Open a company to manage its logins and what it can order.</p>
        </div>
        <input className="cs-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search companies" />
      </div>
      {open && <CompanyPanel key={open.id} company={open} categories={data.categories} logins={logins} headers={headers} shopUrl={shopUrl} onChanged={load} onClose={() => setOpenId(null)} />}
      <div className="cs-grid">
        {companies.map((company) => {
          const cats = Array.isArray(company.shop_categories) ? company.shop_categories.length : null;
          return (
            <button type="button" key={company.id} className={`cs-card ${company.id === openId ? "is-open" : ""}`} onClick={() => { setOpenId(company.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
              <span className="cs-card-icon" aria-hidden="true">{company.name.slice(0, 1).toUpperCase()}</span>
              <span className="cs-card-main">
                <b>{company.name}</b>
                <small>{company.logins ? `🔐 ${company.active_logins} login${company.active_logins === 1 ? "" : "s"}${company.logins > company.active_logins ? ` (+${company.logins - company.active_logins} off)` : ""}` : "🔐 No login yet"}</small>
                <small>{cats === null ? "🛒 Can order everything" : `🛒 ${cats} of ${totalCats} categories`}</small>
              </span>
              <span className="cs-card-go">Settings ›</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
