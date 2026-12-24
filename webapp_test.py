"""Browser end-to-end test for the Customer Management UI.

SAFE TO RUN AGAINST REAL DATA: it only ever changes or deletes the customers it
created itself during this run. Existing customers are never touched.

Start the backend and frontend first, then:

    python webapp_test.py

The customer manager needs the administrator's sign-in. The script signs in through the
login form like a person would; the password is never stored in this file.

Settings (environment variables):
    E2E_UI              default http://localhost:5173
    E2E_API             default http://localhost:9000
    E2E_ADMIN_USER      default admin
    E2E_ADMIN_PASSWORD  asked for (hidden) when not set and run from a terminal

For a run with no AWS account at all, start `backend/tests/e2e_server.py`
instead of the real backend (it prints its own demo password, or uses E2E_ADMIN_PASSWORD).
"""
import getpass
import os
import secrets
import sys
import time
from urllib.parse import urlsplit

UI = os.getenv("E2E_UI", "http://localhost:5173")
API = os.getenv("E2E_API", "http://localhost:9000")
ADMIN_USER = os.getenv("E2E_ADMIN_USER", "admin")

# 1x1 red PNG
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de"
    "0000000d4944415478da63fc63606060f80f00654a7d2d010000000049454e44ae426082"
)

LOCAL_HOSTS = ("localhost", "127.0.0.1", "::1")

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))


def unsafe_target(*urls):
    """Why the administrator's password may not be sent to these addresses, or "" when it may.

    The password is typed into the page at E2E_UI and the sign-in token goes to E2E_API, so both must
    be this computer or be reached over https (never plain http across a network).
    """
    for url in urls:
        parts = urlsplit(url)
        if parts.scheme == "https" and parts.hostname:
            continue
        if parts.scheme == "http" and parts.hostname in LOCAL_HOSTS:
            continue
        return (f"Refusing to use {url!r}: the administrator's password would be sent over plain http "
                "to another computer (or the address is not valid). Use https, or a localhost address.")
    return ""


def admin_password():
    password = os.getenv("E2E_ADMIN_PASSWORD")
    if not password and sys.stdin.isatty() and sys.stdout.isatty():  # a pipe or NUL device is not a person
        password = getpass.getpass(f"Password for '{ADMIN_USER}': ")
    if not password:
        sys.exit("Set E2E_ADMIN_PASSWORD (the administrator's password) and run again.")
    return password


def remove_created(request, api, created_ids, headers):
    """Delete exactly the customers listed in ``created_ids``; return those that failed.

    There is deliberately no "delete everything" helper in this file.
    """
    failed = []
    for customer_id in created_ids:
        response = request.delete(f"{api}/customers/{customer_id}", headers=headers)
        if response.status not in (204, 404):
            failed.append(customer_id)
    return failed


def find_created_ids(request, api, name, email, headers):
    """Ids of the customers this run made, found by their unique name and email in the customer list.

    Used by cleanup in case the page's answer to "Add customer" could not be read, so the id was never
    noted. Only an exact match of both the name and the email of this run counts; nothing is deleted
    here (``remove_created`` does that).
    """
    found, token = [], None
    for _ in range(100):  # pages of up to 1000: far more than a test site holds
        params = {"limit": "1000", **({"next_token": token} if token else {})}
        response = request.get(f"{api}/customers", params=params, headers=headers)
        if response.status != 200:
            break
        body = response.json()
        found += [c["id"] for c in body.get("customers", []) if c.get("name") == name and c.get("email") == email]
        token = body.get("next_token")
        if not token:
            break
    return found


def sign_in(page, auth):
    """Sign in through the login form; keep the session token for the script's own API calls."""
    page.goto(f"{UI}/customers")  # the customer manager; "/" is the public website
    page.get_by_label("Username").fill(ADMIN_USER)
    page.get_by_label("Password").fill(admin_password())
    page.get_by_role("button", name="Sign in").click()
    page.wait_for_selector("#name", timeout=15000)
    token = page.evaluate("JSON.parse(sessionStorage.getItem('ssHomeStayAdminSession')).access_token")
    auth["Authorization"] = f"Bearer {token}"
    check("Signed in as the administrator", True)


def run_checks(page, created_ids, auth, name, email):
    api = page.context.request
    row = page.locator(".customer-table tbody tr", has_text=name)

    # without a token the API refuses (the customer manager is private)
    check("API refuses customers without a token", api.get(f"{API}/customers").status == 401)
    sign_in(page, auth)
    page.wait_for_selector(".list-status, .customer-table", timeout=30000)
    check("App renders", page.locator("h1", has_text="Customer Management").count() == 1)

    page.fill("#name", "Only Name")
    page.fill("#email", "not-an-email")
    page.fill("#mobile", "12")
    page.locator(".submit-bar").click()
    check("Validation: bad email inline error", page.locator("#email-err").count() == 1)
    check("Validation: short mobile inline error", page.locator("#mobile-err").count() == 1)

    page.fill("#name", name)
    page.fill("#email", email)
    page.fill("#mobile", "9876543210")
    page.set_input_files("#image", files=[{"name": "e2e.png", "mimeType": "image/png", "buffer": PNG}])
    page.wait_for_selector(".preview", timeout=5000)
    check("Image preview shown before upload", True)

    with page.expect_response(lambda r: r.request.method == "POST" and r.url == f"{API}/customers",
                              timeout=60000) as info:
        page.locator(".submit-bar").click()
    check("Add Customer POST 201", info.value.status == 201, f"got {info.value.status}")
    try:
        created_ids.append(info.value.json()["id"])
    except Exception as exc:  # noqa: BLE001 - cleanup then finds the customer by its name and email
        check("Add Customer response carries the new id", False, type(exc).__name__)

    page.wait_for_selector(".toast-success", timeout=15000)
    page.get_by_label("Search by name").fill(name)
    row.first.wait_for(timeout=15000)
    check("Customer row appears in table", row.count() == 1)
    thumb = row.locator("img.thumb").first.get_attribute("src")
    check("Row image thumbnail is a presigned URL", bool(thumb) and "Signature=" in thumb)

    row.get_by_role("button", name="Edit").click()
    check("Edit populates name field", page.input_value("#name") == name)
    page.fill("#mobile", "9123456780")
    with page.expect_response(lambda r: r.request.method == "PUT", timeout=60000) as info:
        page.locator(".submit-bar").click()
    check("Update PUT 200", info.value.status == 200, f"got {info.value.status}")
    page.locator(".customer-table tbody tr", has_text="9123456780").wait_for(timeout=15000)

    page.once("dialog", lambda d: d.accept())
    with page.expect_response(lambda r: r.request.method == "DELETE", timeout=60000) as info:
        row.get_by_role("button", name="Delete").click()
    check("Delete returns 204", info.value.status == 204, f"got {info.value.status}")
    if created_ids:
        gone = api.get(f"{API}/customers/{created_ids[-1]}", headers=auth).status
        check("DELETE persisted (GET 404)", gone == 404, f"got {gone}")


def main():
    problem = unsafe_target(UI, API)
    if problem:
        sys.exit(problem)
    from playwright.sync_api import sync_playwright

    created_ids, auth = [], {}
    unique = f"{int(time.time())}-{secrets.token_hex(3)}"
    name, email = f"Browser E2E {unique}", f"browser-{unique}@customermail.dev"
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        page.on("pageerror", lambda e: check("No page errors", False, str(e)))
        try:
            run_checks(page, created_ids, auth, name, email)
        finally:
            request = page.context.request
            if auth:  # signed in: the customer may exist even if its id was never noted
                try:
                    created_ids.extend(i for i in find_created_ids(request, API, name, email, auth)
                                       if i not in created_ids)
                except Exception as exc:  # noqa: BLE001
                    check("Looking up this run's customer for cleanup", False, type(exc).__name__)
            failed = remove_created(request, API, created_ids, auth)
            if failed:
                check("Cleanup of this run's test records", False, f"remove by hand: {failed}")
            browser.close()

    passed = sum(1 for _, ok, _ in results if ok)
    print(f"\n=== BROWSER E2E: {passed}/{len(results)} checks passed ===")
    sys.exit(0 if passed == len(results) else 1)


if __name__ == "__main__":
    main()
