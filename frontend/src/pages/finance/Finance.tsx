// Finance: validate payments recorded by others, follow balances. A project's "% paid" counts validated payments only.
import { Banknote, CheckCircle2, Clock, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../lib/api";
import { dayTime, payMethod, tnd } from "../../lib/format";
import { useLiveRefresh } from "../../lib/live";
import { useFetch } from "../../lib/useFetch";
import { Button, Chip, Drawer, ErrorState, Field, Input, PageHeader, Table, Tabs, useToast } from "../../ui";
import { StatStrip } from "../../ui/dash";
import { now } from "../../lib/clock";

const KIND: Record<string, string> = { deposit: "Deposit", balance: "Balance", bank_loan: "Bank loan", subsidy: "ANME subsidy", other: "Other" };

export default function Finance() {
  const pending = useFetch<any[]>("/finance/payments?status=pending");
  const all = useFetch<any[]>("/finance/payments");
  const bal = useFetch<any[]>("/finance/balances");
  const toast = useToast();
  const [tab, setTab] = useState("todo");
  const [open, setOpen] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [sp] = useSearchParams();
  useEffect(() => { const o = sp.get("open"); if (o) setOpen(+o); }, [sp]);
  const reload = () => { pending.reload(); all.reload(); bal.reload(); };
  useLiveRefresh(["notification"], reload);
  const x = (all.data ?? []).find((y) => y.id === open);
  const act = async (path: string, body: any, ok: string) => {
    setBusy(true); setErr(null);
    try { await api(`/finance/payments/${x.id}/${path}`, { body }); toast({ kind: "ok", title: ok }); setOpen(null); setNote(""); reload(); }
    catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  const month = now().toISOString().slice(0, 7);
  const validatedMonth = (all.data ?? []).filter((y) => y.status === "validated" && String(y.validated_at).startsWith(month)).reduce((a, y) => a + y.amount_tnd, 0);
  const cols = [
    { key: "date", label: "Received", sort: (r: any) => r.received_at, render: (r: any) => dayTime(r.received_at) },
    { key: "project", label: "Project", sort: (r: any) => r.project_id, render: (r: any) => <span><span className="mono">{r.project_id}</span> <span className="text-muted">{r.client_name}</span></span> },
    { key: "kind", label: "Type", render: (r: any) => KIND[r.kind] ?? r.kind },
    { key: "method", label: "Method", render: (r: any) => <span>{payMethod(r.method)}{r.reference && <span className="text-muted"> · {r.reference}</span>}</span> },
    { key: "amount", label: "Amount", align: "right" as const, sort: (r: any) => r.amount_tnd, render: (r: any) => <span className="tabular-nums">{tnd(r.amount_tnd)}</span> },
    { key: "status", label: "Status", render: (r: any) => <Chip kind={r.status === "validated" ? "ok" : r.status === "rejected" ? "blocked" : "risk"}>{r.status === "validated" ? "Validated" : r.status === "rejected" ? "Rejected" : "To validate"}</Chip> },
  ];
  return (
    <div className="max-w-[1300px] flex flex-col gap-5">
      <PageHeader title="Payments" context="Validate the payments recorded by others. A project's paid percentage counts validated payments only." />
      {(pending.error || bal.error) && <ErrorState error={(pending.error || bal.error)!} retry={reload} />}
      <StatStrip items={[
        { icon: <Clock size={20} aria-hidden />, label: "To validate", value: pending.data ? pending.data.length : "…", tone: pending.data?.length ? "risk" : undefined },
        { icon: <Wallet size={20} aria-hidden />, label: "Waiting for validation", value: pending.data ? tnd(pending.data.reduce((a, y) => a + y.amount_tnd, 0)) : "…" },
        { icon: <Banknote size={20} aria-hidden />, label: "Outstanding on projects", value: bal.data ? tnd(bal.data.reduce((a, y) => a + y.outstanding_tnd, 0)) : "…" },
        { icon: <CheckCircle2 size={20} aria-hidden />, label: "Validated this month", value: all.data ? tnd(validatedMonth) : "…" },
      ]} />
      <section className="panel overflow-hidden">
        <div className="px-5 pt-2"><Tabs value={tab} onChange={setTab} tabs={[{ key: "todo", label: "To validate", count: pending.data?.length },
          { key: "balances", label: "Balances", count: bal.data?.length }, { key: "history", label: "History" }]} /></div>
        {tab === "todo" && <Table<any> caption="Payments to validate" rows={pending.data ?? null} loading={!pending.data} rowKey={(r) => r.id} onRowClick={(r) => { setOpen(r.id); setErr(null); }} cols={cols} />}
        {tab === "history" && <Table<any> caption="Payment history" rows={all.data ?? null} loading={!all.data} rowKey={(r) => r.id} onRowClick={(r) => { setOpen(r.id); setErr(null); }} cols={cols} />}
        {tab === "balances" && <Table<any> caption="Balances" rows={bal.data ?? null} loading={!bal.data} rowKey={(r) => r.project_id} cols={[
          { key: "p", label: "Project", sort: (r) => r.project_id, render: (r) => <span><span className="mono">{r.project_id}</span> <span className="text-muted">{r.client_name}, {r.town}</span></span> },
          { key: "c", label: "Contract", align: "right", sort: (r) => r.contract_tnd, render: (r) => tnd(r.contract_tnd) },
          { key: "v", label: "Validated", align: "right", sort: (r) => r.validated_tnd, render: (r) => tnd(r.validated_tnd) },
          { key: "pct", label: "Paid", align: "right", sort: (r) => r.paid_pct, render: (r) => `${r.paid_pct}%` },
          { key: "o", label: "Outstanding", align: "right", sort: (r) => r.outstanding_tnd, render: (r) => <span className="font-medium">{tnd(r.outstanding_tnd)}</span> },
        ]} />}
      </section>
      <Drawer open={!!x} title={x ? `Payment · ${x.project_id}` : ""} onClose={() => setOpen(null)}
        footer={x?.status === "pending" && <>
          <Button variant="danger" disabled={note.trim().length < 3} loading={busy} onClick={() => act("reject", { note }, "Payment rejected")}>Reject</Button>
          <Button variant="success" loading={busy} onClick={() => act("validate", {}, "Payment validated")}>Validate payment</Button></>}>
        {x && <div className="flex flex-col gap-4">
          {err && <ErrorState error={err} />}
          <p className="text-2xl font-semibold tabular-nums">{tnd(x.amount_tnd)}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted">Project</dt><dd><span className="mono">{x.project_id}</span> · {x.client_name}, {x.town}</dd>
            <dt className="text-muted">Type</dt><dd>{KIND[x.kind] ?? x.kind}</dd>
            <dt className="text-muted">Method</dt><dd>{payMethod(x.method)}</dd>
            <dt className="text-muted">Reference</dt><dd>{x.reference || "—"}</dd>
            <dt className="text-muted">Received</dt><dd>{dayTime(x.received_at)}</dd>
            <dt className="text-muted">Recorded by</dt><dd className="mono">{x.recorded_by}</dd>
            {x.validated_at && <><dt className="text-muted">Processed</dt><dd>{dayTime(x.validated_at)} · <span className="mono">{x.validated_by}</span></dd></>}
            {x.note && <><dt className="text-muted">Note</dt><dd>{x.note}</dd></>}
          </dl>
          {x.status === "pending" && <Field label="Reason, if you reject" htmlFor="rn"><Input id="rn" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Cheque returned by the bank" /></Field>}
        </div>}
      </Drawer>
    </div>
  );
}
