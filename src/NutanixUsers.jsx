import { useEffect, useState } from "react";
import axios from "axios";

/* Logins for people from Nutanix (owner only, on the Nutanix page). They open the Nutanix
   dashboard on its own link and see the sales only: no Snackit pages, no uploads or email. */

const API = axios.create({ baseURL: "https://whatsapp-bot-backend-b3nb.onrender.com" });
const LINK = "https://whatsapp-bot-frontend-sepia.vercel.app/?nutanix";
const when = (v) => (v ? new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "Never");

export default function NutanixUsers({ headers, onClose }) {
  const [users, setUsers] = useState(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [shown, setShown] = useState(null); // { name, username, password } shown once
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    API.get("/nutanix/users", { headers }).then((r) => setUsers(r.data)).catch((err) => setError(err.response?.data?.error || "Could not load the logins"));
  }, [headers]);

  const add = async (event) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy("add");
    setError("");
    try {
      const r = (await API.post("/nutanix/users", { name: name.trim(), username: username.trim() || undefined }, { headers })).data;
      setUsers((list) => [...(list || []), r.user]);
      setShown({ name: r.user.name, ...r.credentials });
      setCopied(false);
      setName("");
      setUsername("");
    } catch (err) {
      setError(err.response?.data?.error || "Could not add the login");
    } finally {
      setBusy("");
    }
  };

  const newPassword = async (user) => {
    if (!window.confirm(`Make a new password for ${user.name}? The old one stops working and they're logged out.`)) return;
    setBusy(`pw${user.id}`);
    setError("");
    try {
      const r = (await API.post(`/nutanix/users/${user.id}/password`, {}, { headers })).data;
      setShown({ name: user.name, ...r.credentials });
      setCopied(false);
    } catch (err) {
      setError(err.response?.data?.error || "Could not make a new password");
    } finally {
      setBusy("");
    }
  };

  const remove = async (user) => {
    if (!window.confirm(`Remove ${user.name}'s login? They can't open the Nutanix dashboard any more.`)) return;
    setBusy(`rm${user.id}`);
    setError("");
    try {
      await API.delete(`/nutanix/users/${user.id}`, { headers });
      setUsers((list) => list.filter((u) => u.id !== user.id));
      if (shown?.username === user.username) setShown(null);
    } catch (err) {
      setError(err.response?.data?.error || "Could not remove the login");
    } finally {
      setBusy("");
    }
  };

  const message = shown ? `Nutanix sales dashboard\nLink: ${LINK}\nUsername: ${shown.username}\nPassword: ${shown.password}` : "";
  const copy = async () => {
    try { await navigator.clipboard.writeText(message); setCopied(true); } catch { setCopied(false); }
  };

  return (
    <section className="nx-card nx-users">
      <header className="nx-card-head">
        <h3>👥 Logins for the Nutanix dashboard <small>only you see this</small></h3>
        <button type="button" className="nx-dl" onClick={onClose}>Close</button>
      </header>
      <p className="nx-note">People added here open <b>{LINK.replace("https://", "")}</b> and see the sales dashboard only: no Snackit pages, no uploads, email or checks.</p>

      <form className="nx-users-add" onSubmit={add}>
        <input placeholder="Name (e.g. Rahul — Nutanix)" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <input placeholder="Username (optional)" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={40} />
        <button type="submit" className="nx-upload" disabled={!name.trim() || busy === "add"}>{busy === "add" ? "Adding…" : "+ Add login"}</button>
      </form>
      {error && <div className="nx-alert">{error}</div>}

      {shown && <div className="nx-users-new">
        <div>
          <b>{shown.name}</b> can log in with:
          <pre>{message}</pre>
          <small>The password is shown only now. Copy it and send it to them.</small>
        </div>
        <span className="nx-users-new-actions">
          <button type="button" className="nx-upload" onClick={copy}>{copied ? "✓ Copied" : "Copy"}</button>
          <button type="button" className="nx-dl" onClick={() => setShown(null)}>Done</button>
        </span>
      </div>}

      {users === null && !error ? <p className="nx-muted">Loading…</p> : users?.length === 0 ? <p className="nx-muted">No logins yet.</p> : users && (
        <div className="nx-table-wrap">
          <table className="nx-table">
            <thead><tr><th>Name</th><th>Username</th><th>Added</th><th>Last login</th><th /></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td className="nx-muted">{u.username}</td>
                  <td className="nx-muted">{when(u.created_at)}</td>
                  <td className="nx-muted">{when(u.last_login_at)}</td>
                  <td className="nx-users-actions">
                    <button type="button" className="nx-dl" onClick={() => newPassword(u)} disabled={Boolean(busy)}>{busy === `pw${u.id}` ? "…" : "New password"}</button>
                    <button type="button" className="nx-dl is-danger" onClick={() => remove(u)} disabled={Boolean(busy)}>{busy === `rm${u.id}` ? "…" : "Remove"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
