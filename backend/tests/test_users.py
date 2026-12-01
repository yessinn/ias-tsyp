"""Password change and user management (administrator = project manager)."""
import time

from app import models as m
from app.routers import auth

from conftest import login


def _login(client, email, pw):
    return client.post("/api/auth/login", json={"email": email, "password": pw})


def test_change_password_signs_out_other_sessions(client, session):
    auth._hits.clear()
    email = session.get(m.Employee, "E03").email
    old = login(client, "E03")
    time.sleep(1.1)  # token times are in seconds
    assert client.post("/api/auth/password", json={"current_password": "bad", "new_password": "Newpass2026x"}, headers=old).status_code == 401
    assert client.post("/api/auth/password", json={"current_password": "gpc2026", "new_password": "short1"}, headers=old).status_code == 422
    assert client.post("/api/auth/password", json={"current_password": "gpc2026", "new_password": "onlyletterspassword"}, headers=old).status_code == 422
    r = client.post("/api/auth/password", json={"current_password": "gpc2026", "new_password": "Newpass2026x"}, headers=old)
    assert r.status_code == 200
    new = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.get("/api/auth/me", headers=old).status_code == 401  # old session closed
    assert client.get("/api/auth/me", headers=new).status_code == 200
    assert _login(client, email, "gpc2026").status_code == 401
    assert _login(client, email, "Newpass2026x").status_code == 200
    auth._hits.clear()


def test_admin_manages_users(client, session):
    auth._hits.clear()
    pm = login(client, "E20")  # administrator
    assert client.get("/api/admin/users", headers=login(client, "E03")).status_code == 403
    assert client.get("/api/admin/users", headers=login(client, "E01")).status_code == 403  # the PM has no user admin
    assert len(client.get("/api/admin/users", headers=pm).json()) >= 19

    r = client.post("/api/admin/users", headers=pm, json={"name": "Salma Ben Amor", "role": "Technical engineer", "app_role": "tech_eng"})
    assert r.status_code == 201
    u, temp = r.json()["user"], r.json()["temp_password"]
    assert u["email"] == "salma.benamor.tech@gpc.com" and u["must_change_password"] and u["employee_id"] == "E22"
    me = _login(client, u["email"], temp).json()
    assert me["user"]["must_change_password"] and me["user"]["app_role"] == "tech_eng"

    # role change: the email follows the role
    r = client.patch(f"/api/admin/users/{u['employee_id']}", headers=pm, json={"app_role": "tech_mgr"})
    assert r.json()["email"] == "salma.benamor.techmgr@gpc.com"
    assert _login(client, "salma.benamor.tech@gpc.com", temp).status_code == 401
    assert _login(client, "salma.benamor.techmgr@gpc.com", temp).status_code == 200

    # reset, deactivate, and no self-lockout
    temp2 = client.post(f"/api/admin/users/{u['employee_id']}/reset-password", headers=pm).json()["temp_password"]
    assert _login(client, "salma.benamor.techmgr@gpc.com", temp2).status_code == 200
    client.patch(f"/api/admin/users/{u['employee_id']}", headers=pm, json={"status": "inactive"})
    assert _login(client, "salma.benamor.techmgr@gpc.com", temp2).status_code == 401
    assert client.patch("/api/admin/users/E20", headers=pm, json={"status": "inactive"}).status_code == 409
    assert "password" not in str(client.get("/api/admin/users", headers=pm).json()).replace("must_change_password", "")
    auth._hits.clear()


def test_payment_needs_another_person_to_validate(client, session):
    from sqlmodel import select
    p = session.exec(select(m.Project).where(m.Project.state == "NEW")).first()
    fin = login(client, "E21")
    r = client.post("/api/finance/payments", headers=fin, json={"project_id": p.project_id, "amount_tnd": 100, "kind": "other", "method": "cash"})
    assert r.status_code == 201
    assert client.post(f"/api/finance/payments/{r.json()['id']}/validate", headers=fin).status_code == 409  # own recording
    too_much = client.post("/api/finance/payments", headers=fin, json={"project_id": p.project_id, "amount_tnd": 10_000_000 / 11, "kind": "other", "method": "cash"})
    assert too_much.status_code == 422
