// Admin: engine constants (one config, editable), virtual hardware panel, rules, event log.
import { useEffect, useState } from "react";
import VirtualGate from "../../hw/VirtualGate";
import { api, ApiError } from "../../lib/api";
import { dayTime } from "../../lib/format";
import { useFetch } from "../../lib/useFetch";
import { Button, Chip, cx, ErrorState, PageHeader, Panel, Table, Tabs, useToast } from "../../ui";

const GROUP_LABEL: Record<string, string> = { M1: "Kit compatibility (M1)", M2: "Ranking weights (M2)", M3: "Dispatch (M3)", M4: "Stock forecast (M4)",
  M8: "Automatic sizing (M8)", M9: "Quotation (M9)", M10: "Regional grouping (M10)", crew: "Field traceability", tests: "Commissioning tests",
  people: "People and punctuality (M11)", workflow: "Workflow", simulation: "What-if analysis" };

function Settings() {
  const { data, error, reload } = useFetch<any[]>("/admin/settings");
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [err, setErr] = useState<ApiError | null>(null);
  const toast = useToast();
  const groups = [...new Set((data ?? []).map((s) => s.group))];
  const save = async (k: string) => {
    setErr(null);
    try { await api(`/admin/settings/${k}`, { method: "PUT", body: { value: +edit[k] } }); toast({ kind: "ok", title: `${k} saved` });
      setEdit(({ [k]: _, ...rest }) => rest); reload(); } catch (e) { setErr(e as ApiError); }
  };
  if (error) return <ErrorState error={error} retry={reload} />;
  return (
    <div className="grid gap-5 xl:grid-cols-2 items-start">
      {err && <div className="xl:col-span-2"><ErrorState error={err} /></div>}
      {groups.map((g) => (
        <Panel key={g} title={GROUP_LABEL[g] ?? g} id={`set-${g}`} bodyClass="p-0">
          <ul>{(data ?? []).filter((s) => s.group === g).map((r) => {
            const dirty = edit[r.key] !== undefined && edit[r.key] !== r.value;
            return (
              <li key={r.key} className="flex items-center gap-4 px-5 py-3 border-t border-line">
                <label htmlFor={`set-${r.key}`} className="min-w-0 flex-1">
                  <span className="block font-medium">{r.description.replace(/\s*\(assumption[^)]*\)/i, "").replace(/>=/g, "≥").replace(/<=/g, "≤")}</span>
                  <span className="block mono text-xs text-muted">{r.key}</span>
                </label>
                <input id={`set-${r.key}`} className={cx("w-24 h-10 px-2 mono text-right rounded-lg border", dirty ? "border-brand bg-brand-tint" : "border-line-strong")}
                  value={edit[r.key] ?? r.value} inputMode="decimal"
                  onChange={(e) => setEdit({ ...edit, [r.key]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && dirty && save(r.key)} />
                <Button variant={dirty ? "primary" : "secondary"} disabled={!dirty} onClick={() => save(r.key)}>Save</Button>
              </li>
            );
          })}</ul>
        </Panel>))}
    </div>
  );
}

function Hardware() {
  const { data, reload } = useFetch<any>("/admin/hardware");
  useEffect(() => { const t = setInterval(reload, 3000); return () => clearInterval(t); }, [reload]);
  const tower = data?.tower?.state ?? "off";
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel title="Signal tower" id="hw-tower">
        <div className="flex items-center gap-4">
          <div className="flex flex-col gap-1 p-2 rounded bg-shelf" aria-hidden>
            {["red", "orange", "green"].map((c) => <span key={c} className={cx("w-8 h-8 rounded-full", tower === c ? "" : "opacity-20")}
              style={{ background: c === "red" ? "var(--blocked)" : c === "orange" ? "var(--w2)" : "var(--ok)" }} />)}
          </div>
          <div><p className="font-medium capitalize">{tower}</p><p className="text-muted">{data?.tower?.msg}</p>
            <p className="text-xs text-muted mt-1">Red: open incident or blocked card. Orange: a card at risk. Green: all clear.</p></div>
        </div>
      </Panel>
      <Panel title="Gate" id="hw-gate" className="xl:col-span-2"><VirtualGate /></Panel>
      <Panel title="Messages (same topics and payloads as the real MQTT link)" id="hw-log" className="xl:col-span-2" bodyClass="p-0">
        <ul className="max-h-80 overflow-auto">
          {(data?.log ?? []).length === 0 && <li className="p-4 text-muted">No message yet. Pick a line in a warehouse to light a slot.</li>}
          {(data?.log ?? []).map((l: any, i: number) => (
            <li key={i} className="px-4 py-2 border-b border-line grid sm:grid-cols-[180px_200px_1fr] gap-2 text-sm">
              <span className="mono text-muted">{l.ts}</span><span className="mono">{l.topic}</span><code className="mono text-xs break-all">{JSON.stringify(l.payload)}</code>
            </li>))}
        </ul>
      </Panel>
    </div>
  );
}

function Log() {
  const { data, loading } = useFetch<any[]>("/events?limit=200");
  return (
    <Panel bodyClass="p-0">
      <Table caption="Event log" loading={loading} rows={data} rowKey={(r) => r.id} maxHeight="calc(100dvh - 280px)"
        cols={[
          { key: "ts", label: "When", render: (r) => <span className="mono text-xs">{dayTime(r.ts)}</span> },
          { key: "p", label: "Project", render: (r) => <span className="mono">{r.project_id ?? "—"}</span> },
          { key: "t", label: "Event", render: (r) => r.type.replace(/_/g, " ") },
          { key: "s", label: "State", render: (r) => r.to_state ? <span className="mono text-xs">{r.from_state ?? "∅"} → {r.to_state}</span> : "" },
          { key: "u", label: "Who", render: (r) => r.user_name },
          { key: "d", label: "Detail", render: (r) => <span className="text-muted">{r.detail}</span> },
        ]} />
    </Panel>
  );
}

function Rules() {
  const { data } = useFetch<any[]>("/admin/rules");
  return (
    <Panel bodyClass="p-0">
      <Table caption="Business rules" rows={data} rowKey={(r) => r.rule_id}
        cols={[
          { key: "id", label: "Rule", render: (r) => <span className="mono">{r.rule_id}</span> },
          { key: "a", label: "Area", render: (r) => r.area },
          { key: "r", label: "Rule", render: (r) => r.rule },
          { key: "t", label: "Type", render: (r) => r.type === "hard" ? <Chip kind="blocked">Hard</Chip> : <Chip kind="neutral">Soft</Chip> },
        ]} />
    </Panel>
  );
}

export default function Admin() {
  const [tab, setTab] = useState("settings");
  return (
    <div className="max-w-[1500px]">
      <PageHeader title="Settings" context="Planning rules, engine weights, hardware and the audit log." />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ key: "settings", label: "Constants" }, { key: "hw", label: "Hardware" },
        { key: "rules", label: "Rules" }, { key: "log", label: "Event log" }]} /></div>
      {tab === "settings" && <Settings />}
      {tab === "hw" && <Hardware />}
      {tab === "rules" && <Rules />}
      {tab === "log" && <Log />}
    </div>
  );
}
