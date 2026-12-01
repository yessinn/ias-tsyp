import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, HOME, Role, useAuth } from "./lib/auth";
import { LangProvider } from "./lib/i18n";
import { LiveProvider } from "./lib/live";
import Account from "./pages/account/Account";
import Admin from "./pages/admin/Admin";
import Users from "./pages/admin/Users";
import Finance from "./pages/finance/Finance";
import People from "./pages/hr/People";
import Mission from "./pages/crew/Mission";
import Login from "./pages/Login";
import DeliveryNote from "./pages/DeliveryNote";
import ArchivePage from "./pages/pm/Archive";
import Dispatch from "./pages/pm/Dispatch";
import LiveMap from "./pages/pm/LiveMap";
import ProjectDetail from "./pages/pm/ProjectDetail";
import Ranking from "./pages/pm/Ranking";
import Regions from "./pages/pm/Regions";
import Today from "./pages/pm/Today";
import Inventory from "./pages/purchasing/Inventory";
import Orders from "./pages/purchasing/Orders";
import Runway from "./pages/purchasing/Runway";
import Suppliers from "./pages/purchasing/Suppliers";
import Count from "./pages/warehouse/Count";
import Label from "./pages/warehouse/Label";
import PickQueue from "./pages/warehouse/PickQueue";
import AppShell from "./shell/AppShell";
import { RequestPage, TrackLookup, TrackPage } from "./portal/Portal";
import { RequestsInbox, Reviews, Visits } from "./pages/requests/Requests";
import "./styles/index.css";
import { Empty, ToastProvider } from "./ui";

function Guard({ roles, children }: { roles: Role[]; children: JSX.Element }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="p-8"><div className="skeleton h-8 w-64" /></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.must_change_password && loc.pathname !== "/account") return <Navigate to="/account" replace />;
  if (!roles.includes(user.app_role))
    return (
      <div className="p-8"><Empty art="check" title="Not available for your role."
        body="This page belongs to another desk. Use the left navigation to go back to your own work." /></div>
    );
  return children;
}

function Root() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={user ? HOME[user.app_role] : "/login"} replace />;
}

function App() {
  const { user } = useAuth();
  return (
    <LiveProvider enabled={!!user}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/request" element={<RequestPage />} />
        <Route path="/track" element={<TrackLookup />} />
        <Route path="/track/:code" element={<TrackPage />} />
        <Route path="/" element={<Root />} />
        <Route path="/delivery/:number" element={<Guard roles={["pm", "crew", "wh1", "wh2"]}><DeliveryNote /></Guard>} />
        <Route path="/warehouse/label/:cartId" element={<Guard roles={["wh1", "wh2"]}><Label /></Guard>} />
        <Route element={<Guard roles={["pm", "wh1", "wh2", "purchasing", "crew", "commercial", "hr", "tech_eng", "tech_mgr", "admin", "finance"]}><AppShell /></Guard>}>
          <Route path="/pm" element={<Guard roles={["pm"]}><Today /></Guard>} />
          <Route path="/pm/requests" element={<Guard roles={["pm"]}><RequestsInbox /></Guard>} />
          <Route path="/visits" element={<Guard roles={["tech_eng"]}><Visits /></Guard>} />
          <Route path="/reviews" element={<Guard roles={["tech_mgr"]}><Reviews /></Guard>} />
          <Route path="/pm/new" element={<Navigate to="/pm/requests?new=1" replace />} />
          <Route path="/pm/projects/:pid" element={<Guard roles={["pm"]}><ProjectDetail /></Guard>} />
          <Route path="/pm/regions" element={<Guard roles={["pm"]}><Regions /></Guard>} />
          <Route path="/pm/ranking" element={<Guard roles={["pm"]}><Ranking /></Guard>} />
          <Route path="/pm/dispatch" element={<Guard roles={["pm"]}><Dispatch /></Guard>} />
          <Route path="/pm/map" element={<Guard roles={["pm"]}><LiveMap /></Guard>} />
          <Route path="/pm/archive" element={<Guard roles={["pm"]}><ArchivePage /></Guard>} />
          <Route path="/account" element={<Account />} />
          <Route path="/finance" element={<Guard roles={["finance"]}><Finance /></Guard>} />
          <Route path="/hr" element={<Guard roles={["hr", "admin"]}><People /></Guard>} />
          <Route path="/admin/users" element={<Guard roles={["admin"]}><Users /></Guard>} />
          <Route path="/admin/settings" element={<Guard roles={["admin"]}><Admin /></Guard>} />
          <Route path="/warehouse" element={<Guard roles={["wh1", "wh2"]}><PickQueue /></Guard>} />
          <Route path="/warehouse/count" element={<Guard roles={["wh1", "wh2"]}><Count /></Guard>} />
          <Route path="/purchasing" element={<Guard roles={["purchasing"]}><Runway /></Guard>} />
          <Route path="/purchasing/orders" element={<Guard roles={["purchasing"]}><Orders /></Guard>} />
          <Route path="/purchasing/suppliers" element={<Guard roles={["purchasing"]}><Suppliers /></Guard>} />
          <Route path="/purchasing/inventory" element={<Guard roles={["purchasing"]}><Inventory /></Guard>} />
          <Route path="/crew" element={<Guard roles={["crew"]}><Mission /></Guard>} />
          <Route path="/unavailable" element={<Empty art="board" title="This desk is planned for a later phase."
            body="The Commercial and HR desks are not enabled for this account yet. Contact your administrator." />} />
          <Route path="*" element={<Empty art="box" title="Page not found." body="Use the left navigation or press Ctrl K." />} />
        </Route>
      </Routes>
    </LiveProvider>
  );
}

if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js").catch(() => {});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LangProvider>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
    </LangProvider>
  </StrictMode>,
);
