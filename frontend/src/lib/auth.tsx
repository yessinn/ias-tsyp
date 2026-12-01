import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { api, getToken, setToken } from "./api";


export type Role = "pm" | "wh1" | "wh2" | "purchasing" | "commercial" | "hr" | "crew" | "tech_eng" | "tech_mgr" | "admin" | "finance";
export interface User { employee_id: string; name: string; role: string; app_role: Role; is_driver: boolean;
  electrician_certified: boolean; gps_consent: boolean; email?: string; must_change_password?: boolean }

interface Ctx { user: User | null; loading: boolean; login: (email: string, password: string) => Promise<User>; logout: () => void;
  refresh: () => Promise<void>; adopt: (token: string, user: User) => void }
const AuthCtx = createContext<Ctx>(null!);

export const HOME: Record<Role, string> = { pm: "/pm", wh1: "/warehouse", wh2: "/warehouse", purchasing: "/purchasing",
  crew: "/crew", commercial: "/unavailable", hr: "/hr", tech_eng: "/visits", tech_mgr: "/reviews", admin: "/admin/users", finance: "/finance" };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!getToken());
  const refresh = async () => { setUser(await api<User>("/auth/me")); };
  useEffect(() => {
    if (getToken()) refresh().catch(() => setToken(null)).finally(() => setLoading(false));
  }, []);
  const login = async (email: string, password: string) => {
    const r = await api<{ token: string; user: User }>("/auth/login", { body: { email, password } });
    setToken(r.token);
    setUser(r.user);
    return r.user;
  };
  const logout = () => { setToken(null); setUser(null); };
  const adopt = (token: string, u: User) => { setToken(token); setUser(u); };
  return <AuthCtx.Provider value={{ user, loading, login, logout, refresh, adopt }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);
