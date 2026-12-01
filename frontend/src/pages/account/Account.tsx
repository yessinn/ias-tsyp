// My account: profile and password change. Shown first when an administrator set a temporary password.
import { KeyRound, ShieldCheck } from "lucide-react";
import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError } from "../../lib/api";
import { HOME, useAuth, User } from "../../lib/auth";
import { ROLE_LABEL } from "../../lib/domain";
import { Avatar, Button, ErrorState, Field, Input, PageHeader, useToast } from "../../ui";

export default function Account() {
  const { user, adopt } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const forced = !!user?.must_change_password;
  const strong = pw.length >= 10 && /[A-Za-z]/.test(pw) && /\d/.test(pw);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await api<{ token: string; user: User }>("/auth/password", { body: { current_password: cur, new_password: pw } });
      adopt(r.token, r.user);
      setCur(""); setPw(""); setPw2("");
      toast({ kind: "ok", title: "Password changed", body: "Other sessions of your account were signed out." });
      if (forced) nav(HOME[r.user.app_role]);
    } catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
  };
  if (!user) return null;
  return (
    <div className="max-w-[760px] flex flex-col gap-5">
      <PageHeader title="My account" context={forced ? "Your administrator gave you a temporary password. Choose your own to continue." : "Your profile and password."} />
      <section className="panel p-5 flex items-center gap-4">
        <Avatar name={user.name} size={56} />
        <div className="min-w-0">
          <p className="text-lg font-semibold">{user.name}</p>
          <p className="text-muted">{ROLE_LABEL[user.app_role]} · <span className="mono">{user.employee_id}</span></p>
          <p className="mono text-sm mt-1 break-all">{user.email}</p>
        </div>
      </section>
      <form onSubmit={submit} className="panel p-5 flex flex-col gap-4" aria-label="Change password">
        <h2 className="font-semibold flex items-center gap-2"><KeyRound size={18} aria-hidden />{forced ? "Choose your password" : "Change password"}</h2>
        {err && err.status !== 401 && <ErrorState error={err} />}
        <Field label={forced ? "Temporary password" : "Current password"} htmlFor="cur" error={err?.status === 401 ? err.message : undefined}>
          <Input id="cur" type="password" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} className="h-11" /></Field>
        <Field label="New password" htmlFor="npw" hint="At least 10 characters, with letters and digits.">
          <Input id="npw" type="password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} className="h-11" /></Field>
        <Field label="Repeat the new password" htmlFor="npw2" error={pw2 && pw2 !== pw ? "The two passwords are different." : undefined}>
          <Input id="npw2" type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} className="h-11" /></Field>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="text-sm text-muted flex items-center gap-1.5"><ShieldCheck size={15} aria-hidden />Other devices are signed out after the change.</span>
          <Button type="submit" variant="primary" loading={busy} disabled={!cur || !strong || pw !== pw2}>Save password</Button>
        </div>
      </form>
    </div>
  );
}
