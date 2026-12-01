// Users (administrator): create accounts, change roles, deactivate, reset passwords.
// The email shows the role (first.last.<role>@gpc.com); temporary passwords are shown once.
import { Copy, KeyRound, Plus, UserCheck, UserX } from "lucide-react";
import { useMemo, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { ROLE_LABEL } from "../../lib/domain";
import { useFetch } from "../../lib/useFetch";
import { Avatar, Button, Chip, Dialog, Drawer, ErrorState, Field, Input, PageHeader, Select, Table, useToast } from "../../ui";

const ROLES = ["pm", "wh1", "wh2", "purchasing", "tech_eng", "tech_mgr", "crew", "commercial", "hr"];

function TempPassword({ email, pw }: { email: string; pw: string }) {
  const toast = useToast();
  const copy = () => navigator.clipboard?.writeText(`${email}\n${pw}`).then(() => toast({ kind: "ok", title: "Copied" })).catch(() => {});
  return (
    <div className="flex flex-col gap-3">
      <p>Give these to the person. The password is shown <b>only now</b>; they must change it at the first sign-in.</p>
      <div className="rounded-lg bg-paper p-4 flex flex-col gap-1">
        <span className="text-sm text-muted">Email</span><span className="mono break-all">{email}</span>
        <span className="text-sm text-muted mt-2">Temporary password</span><span className="mono text-xl tracking-wide">{pw}</span>
      </div>
      <Button icon={<Copy size={16} aria-hidden />} onClick={copy}>Copy both</Button>
    </div>
  );
}

export default function Users() {
  const { user: me } = useAuth();
  const { data, error, reload } = useFetch<any[]>("/admin/users");
  const toast = useToast();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [nf, setNf] = useState({ name: "", role: "", app_role: "crew", is_driver: false, electrician_certified: false });
  const [secret, setSecret] = useState<{ email: string; pw: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const rows = useMemo(() => (data ?? []).filter((u) => !q || `${u.name} ${u.email} ${u.employee_id}`.toLowerCase().includes(q.toLowerCase())), [data, q]);
  const u = (data ?? []).find((x) => x.employee_id === open);
  const [role, setRole] = useState("");
  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true); setErr(null);
    try { const r = await fn(); toast({ kind: "ok", title: ok }); reload(); return r; } catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
  };
  const create = async () => {
    const r = await run(() => api("/admin/users", { body: nf }), "Account created");
    if (r) { setSecret({ email: r.user.email, pw: r.temp_password }); setAdding(false); setNf({ name: "", role: "", app_role: "crew", is_driver: false, electrician_certified: false }); }
  };
  const reset = async () => {
    const r = await run(() => api(`/admin/users/${u.employee_id}/reset-password`, { body: {} }), "Password reset");
    if (r) { setSecret({ email: r.email, pw: r.temp_password }); setOpen(null); }
  };
  const active = (data ?? []).filter((x) => x.status === "active").length;

  return (
    <div className="max-w-[1300px] flex flex-col gap-5">
      <PageHeader title="Users" context={data ? `${active} active accounts. The email shows the role: first.last.role@gpc.com.` : "Accounts and roles."}
        action={<Button variant="primary" size="lg" icon={<Plus size={17} aria-hidden />} onClick={() => { setAdding(true); setErr(null); }}>New user</Button>} />
      {error && <ErrorState error={error} retry={reload} />}
      <div className="max-w-sm"><Input aria-label="Search users" placeholder="Search by name, email or ID" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <section className="panel overflow-hidden">
        <Table<any> caption="Users" loading={!data && !error} rows={data ? rows : null} rowKey={(r) => r.employee_id}
          onRowClick={(r) => { setOpen(r.employee_id); setRole(r.app_role); setErr(null); }}
          cols={[
            { key: "name", label: "Name", sort: (r) => r.name, render: (r) => <span className="flex items-center gap-2.5"><Avatar name={r.name} size={30} /><span className="font-medium">{r.name}</span></span> },
            { key: "email", label: "Email", sort: (r) => r.email, render: (r) => <span className="mono text-sm">{r.email}</span> },
            { key: "role", label: "Role", sort: (r) => r.app_role, render: (r) => ROLE_LABEL[r.app_role] ?? r.app_role },
            { key: "id", label: "ID", sort: (r) => r.employee_id, render: (r) => <span className="mono">{r.employee_id}</span> },
            { key: "status", label: "Status", sort: (r) => r.status, render: (r) => r.status === "active"
              ? (r.must_change_password ? <Chip kind="risk">Temporary password</Chip> : <Chip kind="ok">Active</Chip>) : <Chip>Inactive</Chip> },
          ]} />
      </section>

      <Drawer open={adding} title="New user" onClose={() => setAdding(false)}
        footer={<Button variant="primary" loading={busy} disabled={nf.name.trim().split(/\s+/).length < 2 || nf.role.trim().length < 2} onClick={create}>Create account</Button>}>
        <div className="flex flex-col gap-4">
          {err && <ErrorState error={err} />}
          <Field label="First and last name" htmlFor="un"><Input id="un" value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} placeholder="Salma Ben Amor" /></Field>
          <Field label="Job title" htmlFor="ut"><Input id="ut" value={nf.role} onChange={(e) => setNf({ ...nf, role: e.target.value })} placeholder="Installer" /></Field>
          <Field label="Access" htmlFor="ur" hint="Decides the workspace and the end of the email.">
            <Select id="ur" value={nf.app_role} onChange={(e) => setNf({ ...nf, app_role: e.target.value })}>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r] ?? r}</option>)}</Select></Field>
          {nf.app_role === "crew" && <div className="flex gap-5">
            <label className="flex items-center gap-2 h-10 cursor-pointer"><input type="checkbox" className="w-4 h-4" checked={nf.is_driver} onChange={(e) => setNf({ ...nf, is_driver: e.target.checked })} />Driver</label>
            <label className="flex items-center gap-2 h-10 cursor-pointer"><input type="checkbox" className="w-4 h-4" checked={nf.electrician_certified} onChange={(e) => setNf({ ...nf, electrician_certified: e.target.checked })} />Certified electrician</label></div>}
        </div>
      </Drawer>

      <Drawer open={!!u} title={u ? u.name : ""} onClose={() => setOpen(null)}>
        {u && (
          <div className="flex flex-col gap-5">
            {err && <ErrorState error={err} />}
            <div className="flex items-center gap-3"><Avatar name={u.name} size={52} />
              <div className="min-w-0"><p className="font-semibold">{u.role} · <span className="mono">{u.employee_id}</span></p><p className="mono text-sm break-all">{u.email}</p></div></div>
            {u.employee_id === me?.employee_id ? <p className="text-sm text-muted">This is your account. Another administrator can change your role or status; change your password in My account.</p> : <>
              <Field label="Access" htmlFor="er" hint="Changing it changes the email; the person must sign in again.">
                <div className="flex gap-2"><Select id="er" value={role} onChange={(e) => setRole(e.target.value)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r] ?? r}</option>)}</Select>
                  <Button disabled={role === u.app_role} loading={busy} onClick={() => run(() => api(`/admin/users/${u.employee_id}`, { method: "PATCH", body: { app_role: role } }), "Role changed")}>Save</Button></div></Field>
              <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                <Button icon={<KeyRound size={16} aria-hidden />} loading={busy} onClick={reset}>Reset password</Button>
                {u.status === "active"
                  ? <Button variant="danger" icon={<UserX size={16} aria-hidden />} loading={busy} onClick={() => run(() => api(`/admin/users/${u.employee_id}`, { method: "PATCH", body: { status: "inactive" } }), "Account deactivated")}>Deactivate</Button>
                  : <Button variant="success" icon={<UserCheck size={16} aria-hidden />} loading={busy} onClick={() => run(() => api(`/admin/users/${u.employee_id}`, { method: "PATCH", body: { status: "active" } }), "Account reactivated")}>Reactivate</Button>}
              </div></>}
          </div>)}
      </Drawer>

      <Dialog open={!!secret} title="Sign-in details" onClose={() => setSecret(null)} actions={<Button variant="primary" onClick={() => setSecret(null)}>Done</Button>}>
        {secret && <TempPassword email={secret.email} pw={secret.pw} />}
      </Dialog>
    </div>
  );
}
