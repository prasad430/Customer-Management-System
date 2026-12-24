"""Check that the administrator set up with set_admin.py can sign in and use the admin APIs.

    .venv\Scripts\python.exe check_admin_login.py                      (backend on http://localhost:9000)
    .venv\Scripts\python.exe check_admin_login.py http://localhost:8000

It asks for the administrator's username and password (the password is typed without being shown),
signs in to the RUNNING backend, reads the admin-only pages' data (menus, users, roles, enquiries),
signs out and checks that the token then stops working. It prints only PASS / FAIL lines: never the
password, the token, or any record. Nothing is created, changed or deleted.
"""
import getpass
import sys

import httpx

DEFAULT_BASE = "http://localhost:9000"
results = []


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append(ok)
    print(("PASS  " if ok else "FAIL  ") + name + (f"  ({detail})" if detail else ""))


def run_checks(client: httpx.Client, headers: dict) -> None:
    """Everything done with the signed-in token, ending with signing out."""
    me = client.get("/api/auth/me", headers=headers)
    check("/api/auth/me reports the administrator role", me.status_code == 200 and me.json().get("role") == "admin")
    menus = client.get("/api/menus", headers=headers)
    check("Menu Management data loads (all menus, including inactive)", menus.status_code == 200 and isinstance(menus.json(), list),
          f"{len(menus.json())} menus" if menus.status_code == 200 else f"HTTP {menus.status_code}")
    users = client.get("/api/users", headers=headers)
    check("User Management data loads", users.status_code == 200 and isinstance(users.json(), list),
          f"{len(users.json())} accounts" if users.status_code == 200 else f"HTTP {users.status_code}")
    check("roles load", client.get("/api/roles", headers=headers).status_code == 200)
    check("enquiries load", client.get("/api/inquiries", headers=headers).status_code == 200)
    check("signing out works (204)", client.post("/api/auth/logout", headers=headers).status_code == 204)
    check("the signed-out token is refused afterwards (401)", client.get("/api/users", headers=headers).status_code == 401)


def sign_out_after_failure(client: httpx.Client, headers: dict) -> None:
    """Best effort: do not leave a working token behind when a check broke half way."""
    try:
        done = client.post("/api/auth/logout", headers=headers).status_code in (204, 401)
    except httpx.HTTPError:
        done = False
    check("the token was signed out after the failure", done,
          "" if done else "sign it out by hand: it lasts until it expires")


def main(base: str | None = None) -> int:
    base = base or (sys.argv[1] if len(sys.argv) > 1 else DEFAULT_BASE)
    results.clear()
    host = httpx.URL(base).host
    if httpx.URL(base).scheme != "https" and host not in ("localhost", "127.0.0.1", "::1"):
        print(f"Refusing to send a password over plain http to {host}. Use https, or a local address.")
        return 2
    username = input("Administrator username: ").strip()
    # a person at a terminal types the password hidden; only a program feeding stdin (tests) bypasses that
    password = getpass.getpass("Administrator password (hidden): ") if sys.stdin.isatty() else sys.stdin.readline().rstrip("\r\n")
    client = httpx.Client(base_url=base, timeout=60)
    try:
        health = client.get("/health")
    except httpx.HTTPError:
        print(f"Cannot reach the backend at {base}. Start it first (see the README).")
        return 2
    try:
        check("backend is up and connected to DynamoDB", health.status_code == 200 and health.json().get("dynamodb") == "connected")
        login = client.post("/api/auth/login", json={"username": username, "password": password})
        del password
        check("administrator signs in", login.status_code == 200 and login.json().get("role") == "admin", f"HTTP {login.status_code}")
        if login.status_code != 200:
            print("Stopped: the sign-in was refused" + (" (too many wrong attempts, wait a few minutes)." if login.status_code == 429 else "."))
            return 1
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    except (httpx.HTTPError, ValueError, KeyError) as exc:  # nothing was signed in yet, or the answer was unreadable
        check("the sign-in exchange completed", False, type(exc).__name__)
        print("Stopped: the backend did not answer as expected.")
        return 1

    try:
        run_checks(client, headers)
    except (httpx.HTTPError, ValueError, KeyError) as exc:  # a dropped connection, a timeout, an HTML error page
        check("every request completed and was understood", False, type(exc).__name__)
        sign_out_after_failure(client, headers)

    print(f"\n{sum(results)} passed, {len(results) - sum(results)} failed")
    return 0 if all(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
