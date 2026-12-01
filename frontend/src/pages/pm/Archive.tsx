// After-sales and archive (read-only): warranty status per project.
import { Archive as ArchiveIc, ShieldCheck, ShieldAlert, Sun } from "lucide-react";
import { StatStrip } from "../../ui/dash";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { STATE_LABEL } from "../../lib/domain";
import { dayYear, num, tnd } from "../../lib/format";
import { useFetch } from "../../lib/useFetch";
import { Chip, Empty, ErrorState, Input, PageHeader, Panel, Table, Tabs } from "../../ui";

export default function ArchivePage() {
  const { data, error, loading, reload } = useFetch<any[]>("/archive");
  const nav = useNavigate();
  const [tab, setTab] = useState("after");
  const [q, setQ] = useState("");
  const rows = useMemo(() => (data ?? [])
    .filter((r) => (tab === "after" ? r.state !== "ARCHIVED" : r.state === "ARCHIVED"))
    .filter((r) => !q || `${r.project_id} ${r.client_name} ${r.town}`.toLowerCase().includes(q.toLowerCase())), [data, tab, q]);
  const counts = { after: (data ?? []).filter((r) => r.state !== "ARCHIVED").length, arch: (data ?? []).filter((r) => r.state === "ARCHIVED").length };
  return (
    <div className="max-w-[1300px]">
      <PageHeader title="After-sales and archive" context="Projects after the final check. A card stays in after-sales until its warranty ends (24 months by default)." />
      <div className="mb-5"><StatStrip items={[
        { icon: <ShieldCheck size={20} aria-hidden />, label: "In after-sales", value: data ? counts.after : "…" },
        { icon: <ArchiveIc size={20} aria-hidden />, label: "Archived", value: data ? counts.arch : "…" },
        { icon: <ShieldAlert size={20} aria-hidden />, label: "Warranty ending < 90 days", value: data ? data.filter((r) => r.warranty_status === "ending").length : "…", tone: data?.some((r) => r.warranty_status === "ending") ? "risk" : undefined },
        { icon: <Sun size={20} aria-hidden />, label: "Installed power", value: data ? `${num(data.reduce((n, r) => n + r.kwp, 0), 1)} kWp` : "…" },
      ]} /></div>
      {error && <ErrorState error={error} retry={reload} />}
      <Panel bodyClass="p-0">
        <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-2">
          <Tabs value={tab} onChange={setTab} tabs={[{ key: "after", label: "In after-sales", count: counts.after }, { key: "arch", label: "Archived", count: counts.arch }]} />
          <div className="pb-2"><Input aria-label="Filter by ID, client or town" placeholder="Filter by ID, client or town" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        <Table caption="Completed projects" loading={loading} rows={data ? rows : null} rowKey={(r) => r.project_id} maxHeight="calc(100dvh - 300px)"
          onRowClick={(r) => nav(`/pm/projects/${r.project_id}`)} initialSort={{ key: "id", dir: -1 }}
          empty={<Empty art="check" title={q ? "No project matches this filter." : "No project here yet."} />}
          cols={[
            { key: "id", label: "Project", sort: (r) => r.project_id, render: (r) => <span className="mono">{r.project_id}</span> },
            { key: "client", label: "Client", sort: (r) => r.client_name, render: (r) => r.client_name },
            { key: "town", label: "Town", sort: (r) => r.town, render: (r) => r.town },
            { key: "kwp", label: "kWp", align: "right", sort: (r) => r.kwp, render: (r) => <span className="mono">{num(r.kwp, 1)}</span> },
            { key: "value", label: "Contract", align: "right", sort: (r) => r.contract_value_tnd, render: (r) => <span className="mono">{tnd(r.contract_value_tnd)}</span> },
            { key: "state", label: "Stage", render: (r) => STATE_LABEL[r.state] },
            { key: "w", label: "Warranty until", sort: (r) => r.warranty_end ?? "", render: (r) => dayYear(r.warranty_end) },
            { key: "ws", label: "Warranty", sort: (r) => r.warranty_days_left ?? 0, render: (r) =>
              r.warranty_status === "expired" ? <Chip kind="neutral">Expired</Chip> : r.warranty_status === "ending"
                ? <Chip kind="risk">{r.warranty_days_left} days left</Chip> : <Chip kind="ok">Active, {Math.round((r.warranty_days_left ?? 0) / 30)} months</Chip> },
          ]} />
      </Panel>
    </div>
  );
}
