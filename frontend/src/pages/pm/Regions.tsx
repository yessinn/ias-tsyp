// Regional grouping (M10): far projects, why they wait, and the groups proposed by the engine for the PM to decide.
import { CircleCheck, Layers, MapPinned, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../lib/api";
import { dayTime } from "../../lib/format";
import { useLiveRefresh } from "../../lib/live";
import { useFetch } from "../../lib/useFetch";
import { Button, Chip, cx, Drawer, Empty, ErrorState, Field, Input, PageHeader, Reasons, useToast } from "../../ui";
import { StatStrip } from "../../ui/dash";
import MapView from "../../ui/MapView";

const TONE: Record<string, "ok" | "risk" | "blocked" | "brand" | "neutral"> = {
  independent: "ok", grouped: "ok", group_proposed: "brand", waiting_group: "risk", blocked_payment: "blocked", admin_hold: "risk", stock: "risk",
};

export default function Regions() {
  const { data, error, reload } = useFetch<any>("/regions");
  const nav = useNavigate();
  const toast = useToast();
  const [sp] = useSearchParams();
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  useEffect(() => { const o = sp.get("open"); if (o) setOpen(o); }, [sp]);
  useLiveRefresh(["notification", "project"], reload);
  const g = data?.groups.find((x: any) => x.group_id === open);
  const decide = async (approve: boolean) => {
    setBusy(true); setErr(null);
    try { await api(`/regions/groups/${g.group_id}/decide`, { body: { approve, note } }); toast({ kind: "ok", title: approve ? `Group ${g.group_id} approved: materials reserved` : `Group ${g.group_id} rejected` });
      setOpen(null); setNote(""); reload(); }
    catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  const evaluate = async () => {
    const r = await api<any>("/regions/evaluate", { body: {} });
    toast({ kind: "info", title: r.new_groups.length ? `New group proposed: ${r.new_groups.join(", ")}` : "No new group: conditions not met" }); reload();
  };
  const rows: any[] = data?.projects ?? [];
  const proposed = (data?.groups ?? []).filter((x: any) => x.status === "proposed");
  const circles = rows.filter((r) => r.paid_pct >= 100 && ["independent", "group_proposed", "grouped"].includes(r.key))
    .map((r) => ({ lat: r.lat, lon: r.lon, km: data.radius_km, tone: r.key === "grouped" ? "ok" as const : "brand" as const }));
  return (
    <div className="max-w-[1400px] flex flex-col gap-5">
      <PageHeader title="Regional planning" context={data ? `Projects more than ${data.regional_km} km from W1. Fully paid: installed alone. From ${data.min_pct}%: grouped with a fully paid project within ${data.radius_km} km. Below ${data.min_pct}%: waiting for payment.` : "Far projects and regional groups."}
        action={<Button onClick={evaluate}>Check groups now</Button>} />
      {error && <ErrorState error={error} retry={reload} />}
      <StatStrip items={[
        { icon: <MapPinned size={20} aria-hidden />, label: "Regional projects", value: data ? rows.length : "…" },
        { icon: <Layers size={20} aria-hidden />, label: "Groups to decide", value: data ? proposed.length : "…", tone: proposed.length ? "risk" : undefined },
        { icon: <CircleCheck size={20} aria-hidden />, label: "Ready alone", value: data ? rows.filter((r) => r.key === "independent").length : "…" },
        { icon: <Wallet size={20} aria-hidden />, label: "Waiting for payment", value: data ? rows.filter((r) => r.key === "blocked_payment").length : "…" },
      ]} />
      <div className="grid xl:grid-cols-[1.2fr_1fr] gap-5 items-start">
        <section className="panel p-3">
          {data && <MapView height={520} center={[35.3, 10.2]} zoom={7} circles={circles}
            points={rows.map((r) => ({ id: r.project_id, lat: r.lat, lon: r.lon, kind: r.key === "blocked_payment" ? "lead" : "project",
              label: r.project_id, title: `${r.project_id} ${r.town}, ${r.paid_pct}%`, selected: !!r.group_id, onClick: () => nav(`/pm/projects/${r.project_id}`) }))} />}
          <p className="text-xs text-muted mt-2">{data && `Dashed circles: ${data.radius_km} km straight-line radius around fully paid projects. Road distances are longer.`}</p>
        </section>
        <div className="flex flex-col gap-4">
          {proposed.map((x: any) => (
            <button key={x.group_id} onClick={() => { setOpen(x.group_id); setErr(null); }} className="panel p-5 text-left border-brand border-2 hover:shadow-pop cursor-pointer">
              <p className="text-sm text-brand font-medium">{`Group ${x.group_id} · waiting for your decision`}</p>
              <p className="text-lg font-semibold mt-1">{`${x.members.length} projects are ready for regional installation planning`}</p>
              <ul className="mt-2 text-sm">{x.members.map((m: any) => <li key={m.project_id}><span className="mono">{m.project_id}</span> {m.town} · {`${m.paid_pct}%`}{m.distance_km > 0 && ` · ${Math.round(m.distance_km)} km`}</li>)}</ul>
            </button>))}
          <section className="panel">
            <h2 className="font-semibold px-5 h-12 flex items-center border-b border-line">Far projects</h2>
            {data && rows.length === 0 && <Empty art="check" title="No far project waiting." />}
            <ul className="divide-y divide-line">{rows.map((r) => (
              <li key={r.project_id} className="px-5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/pm/projects/${r.project_id}`} className="font-medium hover:text-brand"><span className="mono">{r.project_id}</span> {r.town}</Link>
                  <Chip kind={TONE[r.key] ?? "neutral"}>{r.label}</Chip></div>
                <p className="text-sm text-muted">{`${r.client_name} · ${r.paid_pct}% paid · ${r.road_km} km from W1`}</p>
                <p className="text-sm mt-1">{r.reason}</p>
                {r.nearby?.length > 0 && <p className="text-xs text-muted mt-1">{"Nearby: " + r.nearby.map((n: any) => `${n.project_id} ${n.town} ${n.km} km (${n.paid_pct}%)`).join(" · ")}</p>}
              </li>))}</ul>
          </section>
          {(data?.groups ?? []).filter((x: any) => x.status !== "proposed").length > 0 && (
            <section className="panel"><h2 className="font-semibold px-5 h-12 flex items-center border-b border-line">Decided groups</h2>
              <ul className="divide-y divide-line">{data.groups.filter((x: any) => x.status !== "proposed").map((x: any) => (
                <li key={x.group_id} className="px-5 py-3 flex items-center justify-between gap-2 text-sm">
                  <button className="text-left hover:text-brand cursor-pointer" onClick={() => setOpen(x.group_id)}><span className="mono">{x.group_id}</span> {x.members.map((m: any) => m.project_id).join(" + ")}</button>
                  <Chip kind={x.status === "approved" ? "ok" : "blocked"}>{x.status === "approved" ? "Approved" : "Rejected"}</Chip></li>))}</ul></section>)}
        </div>
      </div>
      <Drawer open={!!g} title={g ? `Regional group ${g.group_id}` : ""} onClose={() => setOpen(null)}
        footer={g?.status === "proposed" && <>
          <Button variant="danger" disabled={note.trim().length < 3} loading={busy} onClick={() => decide(false)}>Reject</Button>
          <Button variant="success" loading={busy} onClick={() => decide(true)}>Approve the group</Button></>}>
        {g && <div className="flex flex-col gap-4">
          {err && <ErrorState error={err} />}
          <MapView height={240} center={[g.members[0].lat, g.members[0].lon]} zoom={8} circles={[{ lat: g.members[0].lat, lon: g.members[0].lon, km: g.radius_km }]}
            points={g.members.map((m: any) => ({ id: m.project_id, lat: m.lat, lon: m.lon, kind: "project", label: m.project_id, selected: true }))} />
          <ul className="flex flex-col gap-2">{g.members.map((m: any) => (
            <li key={m.project_id} className={cx("rounded-lg border p-3", m.paid_pct >= 100 ? "border-ok/40 bg-ok-bg" : "border-line")}>
              <p className="font-medium"><span className="mono">{m.project_id}</span> {m.town} · {m.client_name}</p>
              <p className="text-sm text-muted">{`Payment ${m.paid_pct}% · technical study done · STEG approved`}{m.distance_km > 0 && ` · ${Math.round(m.distance_km)} km`}</p></li>))}</ul>
          <Reasons kind="ok" items={g.reasons} />
          <p className="text-sm text-muted">{g.status === "proposed" ? "Approving reserves the materials of every project and lets the planner put them on one shared trip." :
            `${g.status === "approved" ? "Approved" : "Rejected"} ${dayTime(g.decided_at)}`}</p>
          {g.status === "proposed" && <Field label="Reason, if you reject" htmlFor="gn"><Input id="gn" value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        </div>}
      </Drawer>
    </div>
  );
}
