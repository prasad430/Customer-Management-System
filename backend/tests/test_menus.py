"""Menu API: CRUD, validation, visibility and authorization, over a mock DynamoDB."""
import time

import jwt
import pytest

import config
import database
import menu_service
import seed_menus
from conftest import ADMIN_USER
from test_auth import bearer, forge

TENANT = config.DEFAULT_TENANT_ID


@pytest.fixture()
def client(local_client, resources):
    return local_client


def make(client, headers, name="Home", url="/home", **extra):
    r = client.post("/api/menus", json={"menu_name": name, "menu_url": url, **extra}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


# ------------------------------------------------------------------ create

def test_create_returns_the_full_record(client, admin_headers):
    m = make(client, admin_headers, "About Us", "/about-us", display_order=3, status="inactive", style="accent")
    assert m["menu_name"] == "About Us" and m["menu_url"] == "/about-us"
    assert m["display_order"] == 3 and m["status"] == "inactive" and m["style"] == "accent"
    assert m["tenant_id"] == TENANT and len(m["menu_id"]) == 32
    assert m["created_at"] == m["updated_at"] and m["created_at"].endswith("+00:00")


def test_create_defaults(client, admin_headers):
    m = make(client, admin_headers)
    assert m["status"] == "active" and m["style"] == "link" and m["display_order"] == 0


def test_create_without_order_goes_last(client, admin_headers):
    make(client, admin_headers, "A", "/a", display_order=5)
    make(client, admin_headers, "B", "/b", display_order=2)
    assert make(client, admin_headers, "C", "/c")["display_order"] == 6


def test_create_is_really_stored_in_dynamodb(client, admin_headers):
    m = make(client, admin_headers, "Stored", "/stored", display_order=4)
    raw = database.get_dynamodb().Table(config.MENUS_TABLE).get_item(
        Key={"tenant_id": TENANT, "menu_id": m["menu_id"]})["Item"]
    assert raw["menu_name"] == "Stored" and int(raw["display_order"]) == 4
    assert raw["parent_menu_id"] is None  # a main menu
    assert set(raw) == {"tenant_id", "menu_id", "parent_menu_id", "menu_name", "menu_url", "display_order",
                        "status", "style", "created_at", "updated_at"}


def test_menus_never_touch_the_customers_table(client, admin_headers):
    make(client, admin_headers)
    assert database.get_dynamodb().Table(config.DYNAMODB_TABLE).scan(Limit=10)["Items"] == []


def test_name_is_trimmed_and_whitespace_collapsed(client, admin_headers):
    assert make(client, admin_headers, "  Request   a  Quote ", "/q")["menu_name"] == "Request a Quote"


@pytest.mark.parametrize("body", [
    {"menu_name": "", "menu_url": "/x"},
    {"menu_name": "   ", "menu_url": "/x"},
    {"menu_name": "x" * 61, "menu_url": "/x"},
    {"menu_name": "bad\x00name", "menu_url": "/x"},
    {"menu_name": "Ok"},
    {"menu_url": "/x"},
    {"menu_name": "Ok", "menu_url": ""},
    {"menu_name": "Ok", "menu_url": "about"},
    {"menu_name": "Ok", "menu_url": "javascript:alert(1)"},
    {"menu_name": "Ok", "menu_url": "JaVaScRiPt:alert(1)"},
    {"menu_name": "Ok", "menu_url": "data:text/html,<script>"},
    {"menu_name": "Ok", "menu_url": "//evil.example.com"},
    {"menu_name": "Ok", "menu_url": "/has space"},
    {"menu_name": "Ok", "menu_url": '/quote"onclick="x'},
    {"menu_name": "Ok", "menu_url": "/<script>"},
    {"menu_name": "Ok", "menu_url": "http://"},
    {"menu_name": "Ok", "menu_url": "ftp://example.com"},
    {"menu_name": "Ok", "menu_url": "/" + "a" * 500},
    {"menu_name": "Ok", "menu_url": "/x", "display_order": -1},
    {"menu_name": "Ok", "menu_url": "/x", "display_order": 10000},
    {"menu_name": "Ok", "menu_url": "/x", "display_order": "first"},
    {"menu_name": "Ok", "menu_url": "/x", "status": "deleted"},
    {"menu_name": "Ok", "menu_url": "/x", "style": "blink"},
    {"menu_name": "Ok", "menu_url": "/x", "tenant_id": "someone-else"},
])
def test_invalid_input_is_422_and_nothing_is_saved(client, admin_headers, body):
    r = client.post("/api/menus", json=body, headers=admin_headers)
    assert r.status_code == 422, r.text
    assert isinstance(r.json()["detail"], list) and all("msg" in d for d in r.json()["detail"])
    assert client.get("/api/menus", headers=admin_headers).json() == []


@pytest.mark.parametrize("url", ["/", "/about-us", "/a/b?x=1&y=2#top", "https://example.com", "http://example.com/a?b=c"])
def test_valid_urls_are_accepted(client, admin_headers, url):
    assert make(client, admin_headers, "Ok", url)["menu_url"] == url


def test_malformed_json_is_422(client, admin_headers):
    r = client.post("/api/menus", content=b"{nope", headers={**admin_headers, "Content-Type": "application/json"})
    assert r.status_code == 422


# ------------------------------------------------------------------ read

def test_admin_list_is_ordered_and_includes_inactive(client, admin_headers):
    make(client, admin_headers, "Third", "/3", display_order=30)
    make(client, admin_headers, "First", "/1", display_order=10)
    make(client, admin_headers, "Hidden", "/h", display_order=20, status="inactive")
    names = [m["menu_name"] for m in client.get("/api/menus", headers=admin_headers).json()]
    assert names == ["First", "Hidden", "Third"]


def test_equal_orders_fall_back_to_creation_order(client, admin_headers):
    for n in "ABC":
        make(client, admin_headers, n, f"/{n}", display_order=1)
        time.sleep(0.003)
    assert [m["menu_name"] for m in client.get("/api/menus", headers=admin_headers).json()] == list("ABC")


def test_visitors_see_only_active_menus_in_order_without_signing_in(client, admin_headers):
    make(client, admin_headers, "Shown 2", "/2", display_order=2)
    make(client, admin_headers, "Hidden", "/h", display_order=1, status="inactive")
    make(client, admin_headers, "Shown 1", "/1", display_order=0)
    r = client.get("/api/menus")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    assert [m["menu_name"] for m in r.json()] == ["Shown 1", "Shown 2"]


def test_a_visitor_with_a_bad_token_is_refused_not_treated_as_public(client):
    assert client.get("/api/menus", headers={"Authorization": "Bearer junk"}).status_code == 401


def test_get_one_as_admin_and_visitor(client, admin_headers):
    live = make(client, admin_headers, "Live", "/live")
    dark = make(client, admin_headers, "Dark", "/dark", status="inactive")
    assert client.get(f"/api/menus/{live['menu_id']}").json() == live
    assert client.get(f"/api/menus/{dark['menu_id']}", headers=admin_headers).json() == dark
    assert client.get(f"/api/menus/{dark['menu_id']}").status_code == 404  # looks like it is not there
    assert client.get("/api/menus/" + "0" * 32).status_code == 404


def test_empty_table_lists_as_an_empty_array(client, admin_headers):
    assert client.get("/api/menus").json() == []
    assert client.get("/api/menus", headers=admin_headers).json() == []


# ------------------------------------------------------------------ update

def test_update_changes_only_the_given_fields(client, admin_headers):
    m = make(client, admin_headers, "Old", "/old", display_order=4)
    time.sleep(0.01)
    r = client.put(f"/api/menus/{m['menu_id']}", json={"menu_name": "New", "status": "inactive"}, headers=admin_headers)
    assert r.status_code == 200
    u = r.json()
    assert (u["menu_name"], u["status"]) == ("New", "inactive")
    assert (u["menu_url"], u["display_order"], u["style"]) == ("/old", 4, "link")
    assert u["created_at"] == m["created_at"] and u["updated_at"] > m["updated_at"]
    assert client.get(f"/api/menus/{m['menu_id']}", headers=admin_headers).json() == u


def test_update_can_change_everything_and_order_can_become_zero(client, admin_headers):
    m = make(client, admin_headers, "X", "/x", display_order=7)
    body = {"menu_name": "Y", "menu_url": "https://example.com/y", "display_order": 0, "status": "active", "style": "primary"}
    u = client.put(f"/api/menus/{m['menu_id']}", json=body, headers=admin_headers).json()
    assert {k: u[k] for k in body} == body


def test_update_reorders_the_public_list(client, admin_headers):
    a = make(client, admin_headers, "A", "/a", display_order=1)
    make(client, admin_headers, "B", "/b", display_order=2)
    client.put(f"/api/menus/{a['menu_id']}", json={"display_order": 9}, headers=admin_headers)
    assert [m["menu_name"] for m in client.get("/api/menus").json()] == ["B", "A"]


def test_deactivating_hides_it_from_visitors_and_activating_shows_it(client, admin_headers):
    m = make(client, admin_headers, "Toggle", "/t")
    client.put(f"/api/menus/{m['menu_id']}", json={"status": "inactive"}, headers=admin_headers)
    assert client.get("/api/menus").json() == []
    client.put(f"/api/menus/{m['menu_id']}", json={"status": "active"}, headers=admin_headers)
    assert [x["menu_name"] for x in client.get("/api/menus").json()] == ["Toggle"]


@pytest.mark.parametrize("body", [
    {"menu_name": ""}, {"menu_url": "javascript:x"}, {"display_order": -5}, {"status": "x"},
    {"tenant_id": "other"}, {"menu_id": "other"}, {"created_at": "now"},
])
def test_update_rejects_invalid_input_and_keeps_the_record(client, admin_headers, body):
    m = make(client, admin_headers, "Keep", "/keep")
    assert client.put(f"/api/menus/{m['menu_id']}", json=body, headers=admin_headers).status_code == 422
    assert client.get(f"/api/menus/{m['menu_id']}", headers=admin_headers).json() == m


def test_update_of_a_missing_menu_is_404_and_creates_nothing(client, admin_headers):
    r = client.put("/api/menus/" + "f" * 32, json={"menu_name": "Ghost"}, headers=admin_headers)
    assert r.status_code == 404
    assert client.get("/api/menus", headers=admin_headers).json() == []


def test_update_cannot_recreate_a_menu_deleted_meanwhile(client, admin_headers, monkeypatch):
    m = make(client, admin_headers, "Race", "/race")
    real = menu_service.get_menu_item

    def read_then_lose_it(tenant_id, menu_id):
        item = real(tenant_id, menu_id)
        menu_service.delete_menu(tenant_id, menu_id)  # someone else deletes it right now
        return item

    monkeypatch.setattr(menu_service, "get_menu_item", read_then_lose_it)
    r = client.put(f"/api/menus/{m['menu_id']}", json={"menu_name": "Zombie"}, headers=admin_headers)
    assert r.status_code == 404
    assert client.get("/api/menus", headers=admin_headers).json() == []


# ------------------------------------------------------------------ delete

def test_delete_removes_it_from_dynamodb_and_the_website(client, admin_headers):
    keep = make(client, admin_headers, "Keep", "/keep")
    gone = make(client, admin_headers, "Gone", "/gone")
    assert client.delete(f"/api/menus/{gone['menu_id']}", headers=admin_headers).status_code == 204
    assert [m["menu_id"] for m in client.get("/api/menus").json()] == [keep["menu_id"]]
    raw = database.get_dynamodb().Table(config.MENUS_TABLE).get_item(
        Key={"tenant_id": TENANT, "menu_id": gone["menu_id"]})
    assert "Item" not in raw


def test_delete_of_a_missing_or_already_deleted_menu_is_404(client, admin_headers):
    m = make(client, admin_headers)
    assert client.delete(f"/api/menus/{m['menu_id']}", headers=admin_headers).status_code == 204
    assert client.delete(f"/api/menus/{m['menu_id']}", headers=admin_headers).status_code == 404
    assert client.delete("/api/menus/nope", headers=admin_headers).status_code == 404


# ------------------------------------------------------------------ authorization

def test_every_change_needs_a_token(client, admin_headers):
    m = make(client, admin_headers)
    url = f"/api/menus/{m['menu_id']}"
    attempts = [
        client.post("/api/menus", json={"menu_name": "X", "menu_url": "/x"}),
        client.put(url, json={"menu_name": "Hacked"}),
        client.delete(url),
    ]
    assert [a.status_code for a in attempts] == [401, 401, 401]
    assert client.get(url, headers=admin_headers).json()["menu_name"] == "Home"


def test_a_token_for_another_role_cannot_change_menus(client, admin_headers):
    m = make(client, admin_headers)
    viewer = bearer(forge(role="viewer"))
    assert client.post("/api/menus", json={"menu_name": "X", "menu_url": "/x"}, headers=viewer).status_code == 403
    assert client.put(f"/api/menus/{m['menu_id']}", json={"menu_name": "H"}, headers=viewer).status_code == 403
    assert client.delete(f"/api/menus/{m['menu_id']}", headers=viewer).status_code == 403
    assert client.get("/api/menus", headers=viewer).status_code == 403


def test_expired_and_forged_tokens_cannot_change_menus(client):
    for token in (forge(exp=int(time.time()) - 1),
                  jwt.encode({"sub": "a", "role": "admin", "tenant_id": TENANT, "exp": int(time.time()) + 99},
                             "w" * 40, algorithm="HS256")):
        r = client.post("/api/menus", json={"menu_name": "X", "menu_url": "/x"}, headers=bearer(token))
        assert r.status_code == 401


# ------------------------------------------------------------------ tenants

def test_each_tenant_sees_only_its_own_menus(client, admin_headers):
    mine = make(client, admin_headers, "Mine", "/mine")
    other = bearer(forge(tenant_id="other-tenant"))
    theirs = client.post("/api/menus", json={"menu_name": "Theirs", "menu_url": "/t"}, headers=other).json()

    assert [m["menu_name"] for m in client.get("/api/menus", headers=other).json()] == ["Theirs"]
    assert [m["menu_name"] for m in client.get("/api/menus", headers=admin_headers).json()] == ["Mine"]
    assert [m["menu_name"] for m in client.get("/api/menus").json()] == ["Mine"]  # visitors: default tenant
    # ids do not cross tenants: not for reading, changing or deleting
    assert client.get(f"/api/menus/{theirs['menu_id']}", headers=admin_headers).status_code == 404
    assert client.put(f"/api/menus/{theirs['menu_id']}", json={"menu_name": "x"}, headers=admin_headers).status_code == 404
    assert client.delete(f"/api/menus/{theirs['menu_id']}", headers=admin_headers).status_code == 404
    assert client.get(f"/api/menus/{mine['menu_id']}", headers=other).status_code == 404
    assert client.get(f"/api/menus/{theirs['menu_id']}", headers=other).status_code == 200


# ------------------------------------------------------------------ AWS failures & seeding

def test_a_missing_table_is_a_clear_502_not_a_crash(local_client):
    # no `resources` fixture: the Menus table does not exist
    r = local_client.get("/api/menus")
    assert r.status_code == 502 and "table not found" in r.json()["detail"].lower()


def test_menus_survive_a_restart_of_the_api(client, admin_headers):
    make(client, admin_headers, "Persistent", "/p")
    database.reset_clients()  # a brand-new process would build fresh clients
    assert [m["menu_name"] for m in client.get("/api/menus").json()] == ["Persistent"]


def test_seed_loads_the_original_menus_and_register_once(client, admin_headers):
    assert seed_menus.seed(TENANT) == 12
    assert seed_menus.seed(TENANT) == 0  # second run changes nothing
    menus = client.get("/api/menus").json()
    assert [m["menu_name"] for m in menus] == [
        "About Us", "Dehradun", "Chandigarh", "Shimla", "Delhi", "Hyderabad",
        "Car", "Tour", "Book Now", "Request a Quote", "Login", "Register"]
    assert [m["style"] for m in menus if m["style"] != "link"] == ["primary", "accent"]
    assert [m["menu_url"] for m in menus][-2:] == ["/admin", "/register"]
    assert len(client.get("/api/menus", headers=admin_headers).json()) == 12


def _eleven_without_register(client, admin_headers):
    for order, (name, url, style) in enumerate(seed_menus.ORIGINAL_MENUS[:-1], start=1):
        make(client, admin_headers, name, url, display_order=order, style=style)


def test_add_register_puts_it_after_login_in_an_existing_website(client, admin_headers):
    _eleven_without_register(client, admin_headers)
    before = client.get("/api/menus", headers=admin_headers).json()
    assert seed_menus.add_register(TENANT) is True
    after = client.get("/api/menus", headers=admin_headers).json()
    assert [m["menu_name"] for m in after][-2:] == ["Login", "Register"]
    added = after[-1]
    assert added["menu_url"] == "/register" and added["status"] == "active" and added["tenant_id"] == TENANT
    # every menu that was there is exactly as it was
    assert [m for m in after if m["menu_id"] != added["menu_id"]] == before


def test_add_register_twice_adds_nothing_the_second_time(client, admin_headers):
    _eleven_without_register(client, admin_headers)
    assert seed_menus.add_register(TENANT) is True
    assert seed_menus.add_register(TENANT) is False
    assert len(client.get("/api/menus", headers=admin_headers).json()) == 12


def test_add_register_leaves_a_register_menu_the_admin_made_alone(client, admin_headers):
    _eleven_without_register(client, admin_headers)
    mine = make(client, admin_headers, "Join us", "/Register/", display_order=3)
    assert seed_menus.add_register(TENANT) is False
    menus = client.get("/api/menus", headers=admin_headers).json()
    assert len(menus) == 12 and [m for m in menus if m["menu_id"] == mine["menu_id"]] == [mine]


def test_add_register_works_when_there_is_no_login_menu_or_no_menus(client, admin_headers):
    assert seed_menus.add_register(TENANT) is True  # an empty website: it becomes the first menu
    only = client.get("/api/menus", headers=admin_headers).json()
    assert [m["menu_name"] for m in only] == ["Register"]
    make(client, admin_headers, "Other", "/other", display_order=5)
    client.delete(f"/api/menus/{only[0]['menu_id']}", headers=admin_headers)
    assert seed_menus.add_register(TENANT) is True
    assert [m["menu_name"] for m in client.get("/api/menus", headers=admin_headers).json()] == ["Other", "Register"]


def test_seed_does_not_overwrite_menus_the_admin_already_made(client, admin_headers):
    make(client, admin_headers, "Mine", "/mine")
    assert seed_menus.seed(TENANT) == 0
    assert [m["menu_name"] for m in client.get("/api/menus").json()] == ["Mine"]


def test_menu_routes_keep_the_local_only_rule(resources):
    from fastapi.testclient import TestClient
    import main
    stranger = TestClient(main.app, base_url="http://localhost", client=("203.0.113.9", 4000))
    assert stranger.get("/api/menus").status_code == 403
    assert stranger.post("/api/auth/login", json={"username": "a", "password": "b"}).status_code == 403
