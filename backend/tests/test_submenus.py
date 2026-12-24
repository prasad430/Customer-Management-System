"""Parent menus and submenus: the tree, its rules, public visibility, ordering and tenant isolation."""
import pytest

import config
import database
import menu_service
import seed_menus
from models import MenuCreate

TENANT = config.DEFAULT_TENANT_ID


@pytest.fixture()
def client(local_client, resources):
    return local_client


def make(client, headers, name, url, parent=None, **extra):
    body = {"menu_name": name, "menu_url": url, **extra}
    if parent is not None:
        body["parent_menu_id"] = parent
    r = client.post("/api/menus", json=body, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def names(client, headers=None):
    return [m["menu_name"] for m in client.get("/api/menus", headers=headers or {}).json()]


@pytest.fixture()
def tree(client, admin_headers):
    """Stays (Shimla, Goa), Trips (Car, Tour, Boat) and About; every one active."""
    stays = make(client, admin_headers, "Stays", "/stays")
    trips = make(client, admin_headers, "Trips", "/trips")
    about = make(client, admin_headers, "About", "/about")
    return {
        "stays": stays, "trips": trips, "about": about,
        "shimla": make(client, admin_headers, "Shimla", "/shimla", stays["menu_id"]),
        "goa": make(client, admin_headers, "Goa", "/goa", stays["menu_id"]),
        "car": make(client, admin_headers, "Car", "/car-hire", trips["menu_id"]),
        "tour": make(client, admin_headers, "Tour", "/tour-pack", trips["menu_id"]),
    }


# ------------------------------------------------------------------ creating

def test_a_main_menu_has_no_parent_and_a_submenu_names_its_parent(client, admin_headers):
    main = make(client, admin_headers, "Stays", "/stays")
    sub = make(client, admin_headers, "Shimla", "/shimla", main["menu_id"])
    assert main["parent_menu_id"] is None
    assert sub["parent_menu_id"] == main["menu_id"] and sub["tenant_id"] == TENANT


def test_the_parent_is_really_stored_in_dynamodb(client, admin_headers):
    main = make(client, admin_headers, "Stays", "/stays")
    sub = make(client, admin_headers, "Shimla", "/shimla", main["menu_id"])
    table = database.get_dynamodb().Table(config.MENUS_TABLE)
    assert table.get_item(Key={"tenant_id": TENANT, "menu_id": sub["menu_id"]})["Item"]["parent_menu_id"] == main["menu_id"]
    assert table.get_item(Key={"tenant_id": TENANT, "menu_id": main["menu_id"]})["Item"]["parent_menu_id"] is None
    database.reset_clients()  # a brand-new process
    assert [(m["menu_name"], m["parent_menu_id"]) for m in client.get("/api/menus").json()] == [
        ("Stays", None), ("Shimla", main["menu_id"])]


def test_an_empty_parent_means_a_main_menu(client, admin_headers):
    assert make(client, admin_headers, "A", "/a", parent="")["parent_menu_id"] is None
    assert make(client, admin_headers, "B", "/b", parent="   ")["parent_menu_id"] is None


@pytest.mark.parametrize("bad", ["../x", "a b", "x" * 65, "<script>", "id;drop"])
def test_a_malformed_parent_id_is_422(client, admin_headers, bad):
    r = client.post("/api/menus", json={"menu_name": "X", "menu_url": "/x", "parent_menu_id": bad}, headers=admin_headers)
    assert r.status_code == 422


def test_the_parent_must_exist(client, admin_headers):
    r = client.post("/api/menus", json={"menu_name": "X", "menu_url": "/x", "parent_menu_id": "f" * 32}, headers=admin_headers)
    assert r.status_code == 422 and "does not exist" in r.json()["detail"]
    assert names(client, admin_headers) == []


def test_a_parent_of_another_tenant_does_not_exist_here(client, admin_headers):
    foreign = menu_service.create_menu("other-tenant", MenuCreate(menu_name="Theirs", menu_url="/theirs"))
    r = client.post("/api/menus", json={"menu_name": "X", "menu_url": "/x", "parent_menu_id": foreign.menu_id}, headers=admin_headers)
    assert r.status_code == 422
    r = client.put(f"/api/menus/{make(client, admin_headers, 'Mine', '/mine')['menu_id']}",
                   json={"parent_menu_id": foreign.menu_id}, headers=admin_headers)
    assert r.status_code == 422


def test_a_submenu_cannot_have_a_submenu_when_two_levels_are_the_limit(client, admin_headers, tree):
    r = client.post("/api/menus", json={"menu_name": "Deep", "menu_url": "/deep", "parent_menu_id": tree["shimla"]["menu_id"]},
                    headers=admin_headers)
    assert r.status_code == 422 and "2 levels" in r.json()["detail"]


def test_a_submenu_may_have_any_url_and_style_like_a_main_menu(client, admin_headers, tree):
    sub = make(client, admin_headers, "Partner", "https://partner.example.com", tree["stays"]["menu_id"], style="accent")
    assert sub["menu_url"] == "https://partner.example.com" and sub["style"] == "accent"


def test_only_administrators_create_submenus(client, tree, make_user):
    _, regular = make_user()
    r = client.post("/api/menus", json={"menu_name": "X", "menu_url": "/x", "parent_menu_id": tree["stays"]["menu_id"]}, headers=regular)
    assert r.status_code == 403
    assert client.post("/api/menus", json={"menu_name": "X", "menu_url": "/x", "parent_menu_id": tree["stays"]["menu_id"]}).status_code == 401


# ------------------------------------------------------------------ order

def test_the_list_is_a_tree_each_main_menu_followed_by_its_submenus(client, tree, admin_headers):
    assert names(client, admin_headers) == ["Stays", "Shimla", "Goa", "Trips", "Car", "Tour", "About"]
    assert names(client) == ["Stays", "Shimla", "Goa", "Trips", "Car", "Tour", "About"]


def test_a_new_menu_goes_last_among_its_own_siblings(client, admin_headers, tree):
    assert [tree[k]["display_order"] for k in ("stays", "trips", "about")] == [0, 1, 2]
    assert [tree[k]["display_order"] for k in ("shimla", "goa")] == [0, 1]  # a submenu list starts again at 0
    boat = make(client, admin_headers, "Boat", "/boat", tree["trips"]["menu_id"])
    assert boat["display_order"] == 2
    assert make(client, admin_headers, "Contact", "/contact")["display_order"] == 3


def test_display_order_changes_the_order_of_main_menus_and_of_submenus_separately(client, admin_headers, tree):
    client.put(f"/api/menus/{tree['stays']['menu_id']}", json={"display_order": 9}, headers=admin_headers)
    client.put(f"/api/menus/{tree['goa']['menu_id']}", json={"display_order": 0}, headers=admin_headers)
    client.put(f"/api/menus/{tree['shimla']['menu_id']}", json={"display_order": 5}, headers=admin_headers)
    assert names(client) == ["Trips", "Car", "Tour", "About", "Stays", "Goa", "Shimla"]


def test_a_menu_without_a_parent_field_is_a_main_menu_and_sorts_by_order(client, admin_headers):
    """Menus made before submenus existed carry no parent_menu_id at all."""
    table = database.get_dynamodb().Table(config.MENUS_TABLE)
    table.put_item(Item={"tenant_id": TENANT, "menu_id": "legacy1", "menu_name": "Legacy", "menu_url": "/legacy",
                         "display_order": 1, "status": "active", "style": "link", "created_at": "t", "updated_at": "t"})
    sub = make(client, admin_headers, "Child", "/child", "legacy1")
    listed = client.get("/api/menus").json()
    assert [(m["menu_name"], m["parent_menu_id"]) for m in listed] == [("Legacy", None), ("Child", "legacy1")]
    assert sub["parent_menu_id"] == "legacy1"
    assert client.get("/api/menus/legacy1").json()["parent_menu_id"] is None


def test_seeding_still_creates_main_menus_only(client, admin_headers):
    seed_menus.seed(TENANT)
    assert all(m["parent_menu_id"] is None for m in client.get("/api/menus").json())


# ------------------------------------------------------------------ updating and moving

def test_a_submenu_can_be_renamed_reordered_and_deactivated(client, admin_headers, tree):
    sid = tree["shimla"]["menu_id"]
    r = client.put(f"/api/menus/{sid}", json={"menu_name": "Shimla Hills", "display_order": 7, "status": "inactive"}, headers=admin_headers)
    assert r.status_code == 200
    assert (r.json()["menu_name"], r.json()["display_order"], r.json()["status"]) == ("Shimla Hills", 7, "inactive")
    assert r.json()["parent_menu_id"] == tree["stays"]["menu_id"]  # left alone when not mentioned


def test_a_submenu_moves_to_another_parent(client, admin_headers, tree):
    r = client.put(f"/api/menus/{tree['shimla']['menu_id']}", json={"parent_menu_id": tree["trips"]["menu_id"]}, headers=admin_headers)
    assert r.status_code == 200 and r.json()["parent_menu_id"] == tree["trips"]["menu_id"]
    assert names(client) == ["Stays", "Goa", "Trips", "Shimla", "Car", "Tour", "About"]


def test_null_makes_a_submenu_a_main_menu_again_and_a_main_menu_can_become_a_submenu(client, admin_headers, tree):
    r = client.put(f"/api/menus/{tree['shimla']['menu_id']}", json={"parent_menu_id": None}, headers=admin_headers)
    assert r.status_code == 200 and r.json()["parent_menu_id"] is None
    r = client.put(f"/api/menus/{tree['about']['menu_id']}", json={"parent_menu_id": tree['stays']['menu_id']}, headers=admin_headers)
    assert r.status_code == 200 and r.json()["parent_menu_id"] == tree["stays"]["menu_id"]


def test_a_menu_cannot_be_its_own_parent(client, admin_headers, tree):
    r = client.put(f"/api/menus/{tree['about']['menu_id']}", json={"parent_menu_id": tree["about"]["menu_id"]}, headers=admin_headers)
    assert r.status_code == 422 and "own parent" in r.json()["detail"]


def test_a_menu_cannot_move_under_its_own_submenu(client, admin_headers, tree):
    r = client.put(f"/api/menus/{tree['stays']['menu_id']}", json={"parent_menu_id": tree["shimla"]["menu_id"]}, headers=admin_headers)
    assert r.status_code == 422 and "own submenus" in r.json()["detail"]
    assert client.get(f"/api/menus/{tree['stays']['menu_id']}", headers=admin_headers).json()["parent_menu_id"] is None


def test_a_main_menu_with_submenus_cannot_become_a_submenu_when_that_would_be_three_levels(client, admin_headers, tree):
    r = client.put(f"/api/menus/{tree['stays']['menu_id']}", json={"parent_menu_id": tree["about"]["menu_id"]}, headers=admin_headers)
    assert r.status_code == 422 and "2 levels" in r.json()["detail"]


def test_cycles_are_refused_at_any_depth(client, admin_headers, monkeypatch):
    monkeypatch.setattr(menu_service, "MAX_MENU_DEPTH", 6)  # the data model allows deeper menus
    a = make(client, admin_headers, "A", "/a")
    b = make(client, admin_headers, "B", "/b", a["menu_id"])
    c = make(client, admin_headers, "C", "/c", b["menu_id"])
    d = make(client, admin_headers, "D", "/d", c["menu_id"])
    for victim, new_parent in [(a, d), (a, c), (a, b), (b, d), (b, c), (c, d), (d, d)]:
        r = client.put(f"/api/menus/{victim['menu_id']}", json={"parent_menu_id": new_parent["menu_id"]}, headers=admin_headers)
        assert r.status_code == 422, (victim["menu_name"], new_parent["menu_name"])
    assert [m["parent_menu_id"] for m in client.get("/api/menus", headers=admin_headers).json()] == [
        None, a["menu_id"], b["menu_id"], c["menu_id"]]
    assert names(client, admin_headers) == ["A", "B", "C", "D"]


def test_a_longer_chain_is_allowed_when_the_limit_is_raised_and_stops_at_the_limit(client, admin_headers, monkeypatch):
    monkeypatch.setattr(menu_service, "MAX_MENU_DEPTH", 3)
    a = make(client, admin_headers, "A", "/a")
    b = make(client, admin_headers, "B", "/b", a["menu_id"])
    c = make(client, admin_headers, "C", "/c", b["menu_id"])
    r = client.post("/api/menus", json={"menu_name": "D", "menu_url": "/d", "parent_menu_id": c["menu_id"]}, headers=admin_headers)
    assert r.status_code == 422 and "3 levels" in r.json()["detail"]


def test_a_missing_menu_is_404_when_updated_even_with_a_valid_parent(client, admin_headers, tree):
    r = client.put(f"/api/menus/{'0' * 32}", json={"parent_menu_id": tree["stays"]["menu_id"]}, headers=admin_headers)
    assert r.status_code == 404


# ------------------------------------------------------------------ what the public sees

def test_an_inactive_submenu_is_hidden_from_visitors_but_not_from_administrators(client, admin_headers, tree):
    client.put(f"/api/menus/{tree['goa']['menu_id']}", json={"status": "inactive"}, headers=admin_headers)
    assert "Goa" not in names(client) and "Shimla" in names(client)
    assert "Goa" in names(client, admin_headers)


def test_an_inactive_parent_hides_all_its_submenus_even_active_ones(client, admin_headers, tree):
    client.put(f"/api/menus/{tree['stays']['menu_id']}", json={"status": "inactive"}, headers=admin_headers)
    assert names(client) == ["Trips", "Car", "Tour", "About"]
    assert names(client, admin_headers) == ["Stays", "Shimla", "Goa", "Trips", "Car", "Tour", "About"]
    assert client.get(f"/api/menus/{tree['shimla']['menu_id']}").status_code == 404   # an active child of an inactive parent
    assert client.get(f"/api/menus/{tree['shimla']['menu_id']}", headers=admin_headers).status_code == 200
    client.put(f"/api/menus/{tree['stays']['menu_id']}", json={"status": "active"}, headers=admin_headers)
    assert client.get(f"/api/menus/{tree['shimla']['menu_id']}").status_code == 200


def test_a_child_whose_parent_has_vanished_is_hidden_publicly_and_shown_to_the_administrator(client, admin_headers):
    table = database.get_dynamodb().Table(config.MENUS_TABLE)
    table.put_item(Item={"tenant_id": TENANT, "menu_id": "lost", "parent_menu_id": "gone", "menu_name": "Lost",
                         "menu_url": "/lost", "display_order": 0, "status": "active", "style": "link",
                         "created_at": "t", "updated_at": "t"})
    assert names(client) == []
    assert names(client, admin_headers) == ["Lost"]


def test_visitors_never_get_inactive_menus_whatever_the_tree_looks_like(client, admin_headers, tree):
    for key in ("trips", "about"):
        client.put(f"/api/menus/{tree[key]['menu_id']}", json={"status": "inactive"}, headers=admin_headers)
    assert names(client) == ["Stays", "Shimla", "Goa"]


def test_the_public_list_exposes_the_tree_but_no_secrets(client, tree):
    r = client.get("/api/menus")
    assert r.headers["cache-control"] == "no-store"
    assert set(r.json()[0]) == {"menu_id", "tenant_id", "parent_menu_id", "menu_name", "menu_url",
                                "display_order", "status", "style", "created_at", "updated_at"}


# ------------------------------------------------------------------ deleting

def test_deleting_a_submenu_leaves_its_parent_and_siblings(client, admin_headers, tree):
    assert client.delete(f"/api/menus/{tree['shimla']['menu_id']}", headers=admin_headers).status_code == 204
    assert names(client) == ["Stays", "Goa", "Trips", "Car", "Tour", "About"]


def test_a_main_menu_with_submenus_is_not_deleted_by_accident(client, admin_headers, tree):
    r = client.delete(f"/api/menus/{tree['stays']['menu_id']}", headers=admin_headers)
    assert r.status_code == 409 and "2 submenus" in r.json()["detail"]
    assert names(client, admin_headers) == ["Stays", "Shimla", "Goa", "Trips", "Car", "Tour", "About"]


def test_a_main_menu_is_deleted_with_its_submenus_on_request(client, admin_headers, tree):
    assert client.delete(f"/api/menus/{tree['stays']['menu_id']}?cascade=true", headers=admin_headers).status_code == 204
    assert names(client, admin_headers) == ["Trips", "Car", "Tour", "About"]
    table = database.get_dynamodb().Table(config.MENUS_TABLE)
    for key in ("stays", "shimla", "goa"):
        assert "Item" not in table.get_item(Key={"tenant_id": TENANT, "menu_id": tree[key]["menu_id"]})


def test_a_menu_without_submenus_deletes_with_or_without_the_cascade_flag(client, admin_headers, tree):
    assert client.delete(f"/api/menus/{tree['about']['menu_id']}?cascade=true", headers=admin_headers).status_code == 204
    assert client.delete(f"/api/menus/{tree['car']['menu_id']}", headers=admin_headers).status_code == 204


def test_cascade_removes_every_level(client, admin_headers, monkeypatch):
    monkeypatch.setattr(menu_service, "MAX_MENU_DEPTH", 4)
    a = make(client, admin_headers, "A", "/a")
    b = make(client, admin_headers, "B", "/b", a["menu_id"])
    c = make(client, admin_headers, "C", "/c", b["menu_id"])
    make(client, admin_headers, "D", "/d", c["menu_id"])
    keep = make(client, admin_headers, "Keep", "/keep")
    r = client.delete(f"/api/menus/{a['menu_id']}", headers=admin_headers)
    assert r.status_code == 409 and "3 submenus" in r.json()["detail"]
    assert client.delete(f"/api/menus/{a['menu_id']}?cascade=true", headers=admin_headers).status_code == 204
    assert names(client, admin_headers) == ["Keep"] and keep


def test_deleting_a_missing_menu_is_404_with_or_without_cascade(client, admin_headers):
    assert client.delete(f"/api/menus/{'0' * 32}?cascade=true", headers=admin_headers).status_code == 404


def test_cascade_never_touches_another_tenants_menus(client, admin_headers, tree):
    foreign = menu_service.create_menu("other-tenant", MenuCreate(menu_name="Theirs", menu_url="/theirs"))
    menu_service.create_menu("other-tenant", MenuCreate(menu_name="Their child", menu_url="/tc", parent_menu_id=foreign.menu_id))
    client.delete(f"/api/menus/{tree['stays']['menu_id']}?cascade=true", headers=admin_headers)
    assert [m.menu_name for m in menu_service.list_menus("other-tenant")] == ["Theirs", "Their child"]
    # and an administrator of this tenant cannot delete theirs
    assert client.delete(f"/api/menus/{foreign.menu_id}?cascade=true", headers=admin_headers).status_code == 404


def test_only_administrators_delete_menus_with_submenus(client, tree, make_user):
    _, regular = make_user()
    assert client.delete(f"/api/menus/{tree['stays']['menu_id']}?cascade=true", headers=regular).status_code == 403
    assert client.delete(f"/api/menus/{tree['stays']['menu_id']}?cascade=true").status_code == 401
    assert len(client.get("/api/menus").json()) == 7


# ------------------------------------------------------------------ tenants

def test_two_tenants_have_separate_trees(client, admin_headers, tree):
    other_main = menu_service.create_menu("other-tenant", MenuCreate(menu_name="Theirs", menu_url="/theirs"))
    menu_service.create_menu("other-tenant", MenuCreate(menu_name="Sub", menu_url="/sub", parent_menu_id=other_main.menu_id))
    assert [m.menu_name for m in menu_service.list_menus("other-tenant")] == ["Theirs", "Sub"]
    assert "Theirs" not in names(client, admin_headers) and len(names(client, admin_headers)) == 7


# ------------------------------------------------------------------ service level

def test_the_service_checks_the_same_rules_without_the_api(resources):
    a = menu_service.create_menu(TENANT, MenuCreate(menu_name="A", menu_url="/a"))
    b = menu_service.create_menu(TENANT, MenuCreate(menu_name="B", menu_url="/b", parent_menu_id=a.menu_id))
    with pytest.raises(menu_service.MenuParentError):
        menu_service.create_menu(TENANT, MenuCreate(menu_name="C", menu_url="/c", parent_menu_id=b.menu_id))
    with pytest.raises(menu_service.MenuHasChildrenError):
        menu_service.delete_menu(TENANT, a.menu_id)
    assert menu_service.delete_menu(TENANT, a.menu_id, cascade=True) == 2
    assert menu_service.list_menus(TENANT) == []
