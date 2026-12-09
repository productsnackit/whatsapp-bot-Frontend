import { useState } from "react";
import axios from "axios";
import NutanixDashboard from "./NutanixDashboard.jsx";
import "./styles.css";

/* The Nutanix dashboard on its own link (/?nutanix): its own login and page, no Snackit sidebar.
   Anyone with the "Nutanix dashboard" tick (Employees & access) can log in here. */

const API = axios.create({ baseURL: "https://whatsapp-bot-backend-b3nb.onrender.com" });
const KEY = "nutanixToken";

export default function NutanixApp() {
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
      const { data } = (await API.post("/login", { username: form.username.trim(), password: form.password }));
      if (!data.isAdmin && !(data.pages || []).includes("nutanix")) {
        API.post("/logout", {}, { headers: { Authorization: `Bearer ${data.token}` } }).catch(() => {});
        setError("This login doesn't have the Nutanix dashboard.");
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
  const logout = () => {
    API.post("/logout", {}, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    localStorage.removeItem(KEY);
    localStorage.removeItem(`${KEY}Name`);
    setToken("");
  };

  if (!token) {
    return (
      <div className="nxa-login">
        <form className="nxa-login-card" onSubmit={login}>
          <div className="nxa-logo">N</div>
          <h1>Nutanix</h1>
          <p>Vending machines · Business Dashboard</p>
          <input placeholder="Username" autoComplete="username" value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} />
          <input placeholder="Password" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
          {error && <div className="nxa-error">{error}</div>}
          <button type="submit" disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
          <small>Powered by Snackit</small>
        </form>
      </div>
    );
  }
  return (
    <div className="nxa-shell">
      <header className="nxa-bar">
        <div className="nxa-bar-brand"><span className="nxa-logo is-small">N</span><b>Nutanix</b><span>Vending machines</span></div>
        <div className="nxa-bar-user">{name && <span>{name}</span>}<button type="button" onClick={logout}>Log out</button></div>
      </header>
      <main className="nxa-main">
        <NutanixDashboard token={token} onExpired={logout} />
      </main>
    </div>
  );
}
