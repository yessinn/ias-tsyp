// Sign-in: work email and password. The role comes from the account (first.last.<role>@gpc.com).
import { ClipboardList, Lock, Mail, Sun } from "lucide-react";
import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError } from "../lib/api";
import { HOME, useAuth } from "../lib/auth";
import { LangSwitch } from "../lib/i18n";
import { Button, ErrorState, Field, Input } from "../ui";

/** Drawn scene: rooftops with panels, the warehouse and a truck on the road (SVG, no images). */
function Scene() {
  return (
    <svg viewBox="0 0 520 300" className="w-full h-auto" role="img" aria-label="Illustration: solar rooftops, the GPC warehouse and a delivery truck">
      <circle cx="430" cy="62" r="34" fill="var(--sun)" />
      <path d="M0 238 H520 V300 H0Z" fill="#E6EDF5" />
      <path d="M0 262 H520" stroke="#C9D6E5" strokeWidth="10" />
      <path d="M0 262 H520" stroke="#fff" strokeWidth="1.5" strokeDasharray="14 12" />
      {/* houses with panels */}
      {[[18, 150], [120, 170]].map(([x, y], i) => (
        <g key={i}>
          <rect x={x} y={y + 30} width="88" height={238 - y - 30} fill="#fff" stroke="#C9D6E5" />
          <path d={`M${x - 8} ${y + 32} L${x + 44} ${y} L${x + 96} ${y + 32}Z`} fill="#DDE6F0" />
          {[0, 1, 2].map((k) => <path key={k} d={`M${x + 50 + k * 13} ${y + 6 + k * 8} l12 7 l-10 6 l-12 -7z`} fill="var(--brand)" opacity=".9" />)}
          <rect x={x + 34} y={y + 62} width="20" height={238 - y - 62} fill="#DDE6F0" />
        </g>
      ))}
      {/* warehouse */}
      <path d="M250 238 V138 L330 108 L410 138 V238Z" fill="#fff" stroke="#C9D6E5" />
      <rect x="292" y="178" width="76" height="60" fill="#DDE6F0" />
      {[0, 1, 2, 3].map((k) => <path key={k} d={`M292 ${186 + k * 13} H368`} stroke="#C9D6E5" />)}
      <rect x="258" y="146" width="30" height="10" rx="2" fill="var(--w1)" /><rect x="372" y="146" width="30" height="10" rx="2" fill="var(--w2)" />
      <text x="330" y="168" textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink)">GPC</text>
      {/* truck */}
      <g transform="translate(408 222)">
        <rect x="0" y="0" width="62" height="34" rx="4" fill="#fff" stroke="#C9D6E5" />
        <path d="M62 10 H82 L94 22 V34 H62Z" fill="var(--brand)" />
        <circle cx="16" cy="38" r="8" fill="var(--ink)" /><circle cx="78" cy="38" r="8" fill="var(--ink)" />
        <rect x="8" y="9" width="24" height="10" rx="2" fill="var(--success)" />
      </g>
    </svg>
  );
}

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { const u = await login(email.trim(), pw); nav(HOME[u.app_role]); }
    catch (x) { setErr(x as ApiError); setPw(""); } finally { setBusy(false); }
  };
  const bad = err?.status === 401 || err?.status === 422;

  return (
    <div className="min-h-dvh grid lg:grid-cols-[minmax(380px,520px)_1fr] bg-paper">
      <aside className="bg-surface p-8 lg:p-12 flex flex-col gap-8 shadow-[1px_0_0_var(--line)]">
        <div className="flex items-center gap-3">
          <img src="/gpc-mark.png" alt="" className="h-11 w-auto" />
          <div className="leading-none"><p className="text-xl font-semibold tracking-tight">GPC<span className="text-brand">Ops</span></p>
            <p className="text-sm text-muted mt-1">Green Power Company</p></div>
        </div>
        <div>
          <h1 className="text-xl leading-tight max-w-[20ch]">From the first call to the warranty, one project card.</h1>
          <p className="text-muted mt-2 max-w-[44ch]">Planning, warehouses, dispatch and crews for solar installations in Sfax.</p>
        </div>
        <div className="mt-auto hidden lg:block"><Scene /></div>
      </aside>

      <main className="relative p-6 lg:p-14 flex flex-col justify-center items-center w-full">
        <LangSwitch className="self-end mb-4 lg:mb-0 lg:absolute lg:top-6 lg:right-6" />
        <div className="w-full max-w-md">
          <form onSubmit={submit} className="panel rounded-2xl p-7" aria-label="Sign in">
            <h2 className="text-xl">Sign in</h2>
            <p className="text-muted mt-1 mb-6">Use your GPC work email.</p>
            <div className="flex flex-col gap-4">
              <Field label="Email" htmlFor="email">
                <Input id="email" type="email" autoComplete="username" autoFocus required value={email} placeholder="first.last.pm@gpc.com"
                  onChange={(e) => setEmail(e.target.value)} aria-invalid={bad} className="h-12 text-md" />
              </Field>
              <Field label="Password" htmlFor="pw" error={bad ? "Wrong email or password." : undefined}>
                <Input id="pw" type="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)}
                  aria-invalid={bad} className="h-12 text-md" />
              </Field>
            </div>
            {err && !bad && <div className="mt-3"><ErrorState error={err} /></div>}
            <Button type="submit" variant="primary" size="lg" className="w-full mt-6" loading={busy} disabled={!email || !pw} icon={<Lock size={16} aria-hidden />}>Sign in</Button>
            <p className="mt-4 text-xs text-muted flex items-center gap-1.5"><Mail size={14} aria-hidden />Forgot your password? Ask your administrator.</p>
          </form>

          <div className="mt-4 rounded-2xl border border-line bg-brand-tint p-5 flex flex-wrap items-center gap-3">
            <Sun size={22} className="text-brand" aria-hidden />
            <span className="flex-1 min-w-[180px]"><span className="block font-semibold">Are you a client?</span>
              <span className="block text-sm text-muted">Ask for a solar installation or follow your request.</span></span>
            <Link to="/request" className="h-10 px-4 rounded-lg bg-brand text-white grid place-items-center font-medium hover:opacity-90">Request an installation</Link>
            <Link to="/track" className="h-10 px-4 rounded-lg border border-line-strong bg-surface grid place-items-center font-medium hover:bg-paper">Track my request</Link>
          </div>
          <p className="mt-6 text-xs text-muted flex items-center gap-1.5"><ClipboardList size={14} aria-hidden />Access is limited to GPC staff. Every action is logged.</p>
        </div>
      </main>
    </div>
  );
}
