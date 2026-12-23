import { useEffect, useMemo, useState } from "react";

/* Admin Settings: each vending machine's own Paytm merchant ID (MID). Type it in the box (saves
   when you leave the box) or upload an Excel with "Machine ID" and "MID" columns.
   Only MIDs live here; merchant keys are never typed on this page. See machines.js on the server. */

const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve({ name: file.name, data: reader.result });
  reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
  reader.readAsDataURL(file);
});

export default function PaytmMidsCard({ api, headers }) {
  const [machines, setMachines] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState({});
  const [search, setSearch] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const authorization = headers.Authorization;
  const config = { headers: { Authorization: authorization } };

  useEffect(() => {
    let alive = true;
    api.get("/admin/paytm-mids", { headers: { Authorization: authorization } })
      .then((response) => { if (alive) setMachines(response.data.machines || []); })
      .catch((err) => { if (alive) setMessage({ error: err.response?.data?.error || "Could not load machines" }); });
    return () => { alive = false; };
  }, [api, authorization]);

  const save = async (machine) => {
    const value = (drafts[machine.code] ?? machine.paytm_mid ?? "").trim();
    if (value === (machine.paytm_mid || "")) return;
    setSaving((current) => ({ ...current, [machine.code]: "saving" }));
    try {
      const response = await api.patch(`/admin/paytm-mids/${machine.code}`, { mid: value }, config);
      setMachines((list) => list.map((m) => (m.code === machine.code ? response.data.machine : m)));
      setDrafts((current) => { const next = { ...current }; delete next[machine.code]; return next; });
      setSaving((current) => ({ ...current, [machine.code]: "saved" }));
      setTimeout(() => setSaving((current) => ({ ...current, [machine.code]: "" })), 1500);
    } catch (err) {
      setSaving((current) => ({ ...current, [machine.code]: "error" }));
      setMessage({ error: `${machine.code.toUpperCase()}: ${err.response?.data?.error || "Could not save"}` });
    }
  };

  const upload = async (file) => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await api.post("/admin/paytm-mids/upload", { file: await readFile(file) }, config);
      setMachines(response.data.machines || []);
      setDrafts({});
      const missed = response.data.not_found_count;
      setMessage({ ok: `Saved ${response.data.saved} MIDs.${missed ? ` ${missed} rows skipped (machine not found): ${response.data.not_found.join(", ")}` : ""}` });
    } catch (err) {
      setMessage({ error: err.response?.data?.error || "Could not read the sheet" });
    } finally {
      setBusy(false);
    }
  };

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();
    return (machines || []).filter((m) => (!onlyMissing || !m.paytm_mid)
      && (!words || `${m.code} ${m.location} ${m.address || ""} ${m.paytm_mid || ""}`.toLowerCase().includes(words)));
  }, [machines, search, onlyMissing]);
  const withMid = (machines || []).filter((m) => m.paytm_mid).length;

  return (
    <div className="admin-settings-card pr-card pm-card">
      <div className="admin-settings-card-heading">
        <div>
          <h3>💳 Paytm machine MIDs</h3>
          <p>Each machine's own Paytm merchant ID (MID). Type it in the box (it saves by itself), or upload an Excel with a <b>Machine ID</b> column and a <b>MID</b> column. Only MIDs go here, never the merchant key.</p>
        </div>
      </div>
      {!machines ? <p className="pr-note">{message?.error || "Loading…"}</p> : (
        <>
          <div className="pm-bar">
            <span className={`pm-count ${withMid === machines.length ? "is-done" : ""}`}><b>{withMid}</b> of {machines.length} machines have a MID</span>
            <input className="pm-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search location, machine ID or MID" aria-label="Search machines" />
            <label className="pm-missing"><input type="checkbox" checked={onlyMissing} onChange={(event) => setOnlyMissing(event.target.checked)} /> Only missing</label>
            <label className={`audit-btn pm-upload ${busy ? "is-busy" : ""}`}>
              {busy ? "Reading…" : "📤 Upload Excel"}
              <input type="file" accept=".xlsx,.xls,.csv" hidden disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) upload(file); }} />
            </label>
          </div>
          {message?.error && <div className="ea-error">{message.error}</div>}
          {message?.ok && <div className="acc-ok">{message.ok}</div>}
          <div className="pm-table">
            <div className="pm-row pm-head"><span>Location</span><span>Machine ID</span><span>Paytm MID</span></div>
            {shown.map((machine) => (
              <div className="pm-row" key={machine.code}>
                <span className="pm-loc" title={machine.address || ""}>{machine.location}</span>
                <span className="pm-code">{machine.code.toUpperCase()}</span>
                <span className="pm-mid">
                  <input
                    value={drafts[machine.code] ?? machine.paytm_mid ?? ""}
                    onChange={(event) => setDrafts((current) => ({ ...current, [machine.code]: event.target.value }))}
                    onBlur={() => save(machine)}
                    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                    placeholder="Add MID"
                    aria-label={`Paytm MID for ${machine.code.toUpperCase()}`}
                    spellCheck={false}
                  />
                  <i className={`pm-state is-${saving[machine.code] || "idle"}`}>{saving[machine.code] === "saving" ? "…" : saving[machine.code] === "saved" ? "✓" : saving[machine.code] === "error" ? "!" : ""}</i>
                </span>
              </div>
            ))}
            {!shown.length && <p className="pr-note">No machines match.</p>}
          </div>
        </>
      )}
    </div>
  );
}
