"""Regression tests from the code review: looping menu trees never fail with a 500, and menu updates
and moves are saved only if nobody changed the menu in between (409 otherwise)."""
import pytest

import config
import database
import menu_service

TENANT = config.DEFAULT_TENANT_ID


@pytest.fixture()
def client(local_client, resources):
    return local_client


def table():
    return database.get_dynamodb().Table(config.MENUS_TABLE)


def raw(menu_id, parent=None, name=None, status="active", order=0, **extra):
    """A menu item written straight to the table, as damaged or old data would be."""
    item = {"tenant_id": TENANT, "menu_id": menu_id, "parent_menu_id": parent, "menu_name": name or menu_id.title(),
            "menu_url": f"/{menu_id}", "display_order": order, "status": status, "style": "link",
            "created_at": "2024-01-01T00:00:00.000+00:00", "updated_at": "2024-01-01T00:00:00.000+00:00", **extra}
    table().put_item(Item=item)
    return item


def make(client, headers, name, url, parent=None):
    body = {"menu_name": name, "menu_url": url, **({"parent_menu_id": parent} if parent else {})}
    r = client.post("/api/menus", json=body, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


# ------------------------------------------------------------------ looping trees

def items(*pairs):
    return [{"menu_id": m, "parent_menu_id": p} for m, p in pairs]


def test_the_height_of_a_looping_tree_is_finite():
    assert menu_service._height(items(("a", "b"), ("b", "a")), "a") == 2
    assert menu_service._height(items(("a", "a")), "a") == 1
    assert menu_service._height(items(("a", None)), "a") == 1
    assert menu_service._height(items(("a", None), ("b", "a"), ("c", "b")), "a") == 3


def test_a_very_deep_chain_does_not_overflow_the_stack():
    deep = [{"menu_id": f"m{n}", "parent_menu_id": f"m{n - 1}" if n else None} for n in range(3000)]
    assert menu_service._height(deep, "m0") == 3000
    assert len(menu_service._in_tree_order(deep)) == 3000


def test_the_descendants_of_a_looping_tree_never_include_the_menu_itself_or_repeat():
    found = menu_service._descendants(items(("a", "b"), ("b", "a"), ("c", "b")), "a")
    assert sorted(m["menu_id"] for m in found) == ["b", "c"]


def test_a_menu_loop_in_stored_data_does_not_break_the_list_and_is_visible_to_the_administrator(client, admin_headers):
    raw("home", name="Home", order=0)
    raw("a", parent="b", name="Loop A", order=1)
    raw("b", parent="a", name="Loop B", order=2)
    r = client.get("/api/menus", headers=admin_headers)
    assert r.status_code == 200
    assert {m["menu_name"] for m in r.json()} == {"Home", "Loop A", "Loop B"}  # still there to be fixed


def test_a_menu_loop_is_never_shown_to_visitors(client):
    raw("home", name="Home")
    raw("a", parent="b", name="Loop A")
    raw("b", parent="a", name="Loop B")
    r = client.get("/api/menus")
    assert r.status_code == 200 and [m["menu_name"] for m in r.json()] == ["Home"]
    assert client.get("/api/menus/a").status_code == 404


def test_moving_a_menu_of_a_looping_tree_is_an_error_not_a_500(client, admin_headers):
    raw("home", name="Home")
    raw("a", parent="b")
    raw("b", parent="a")
    r = client.put("/api/menus/home", json={"parent_menu_id": "a"}, headers=admin_headers)
    assert r.status_code in (200, 422)  # whatever the rules say, never a server error


def test_deleting_a_looping_menu_with_its_submenus_works(client, admin_headers):
    raw("a", parent="b")
    raw("b", parent="a")
    assert client.delete("/api/menus/a?cascade=true", headers=admin_headers).status_code == 204
    assert client.get("/api/menus", headers=admin_headers).json() == []


# ------------------------------------------------------------------ concurrent edits

def interleave(monkeypatch, name, then):
    """Run ``then()`` once, just after the named service function has returned (a change by somebody
    else between this request reading the menu and saving it)."""
    real = getattr(menu_service, name)
    state = {"done": False}

    def wrapper(*args, **kwargs):
        result = real(*args, **kwargs)
        if not state["done"]:
            state["done"] = True
            then(result)
        return result
    monkeypatch.setattr(menu_service, name, wrapper)


def stored(menu_id):
    return table().get_item(Key={"tenant_id": TENANT, "menu_id": menu_id}, ConsistentRead=True)["Item"]


def test_an_update_after_somebody_elses_update_is_a_409_and_does_not_overwrite_it(client, admin_headers, monkeypatch):
    menu = make(client, admin_headers, "Stays", "/stays")
    interleave(monkeypatch, "get_menu_item",
               lambda item: table().put_item(Item={**item, "menu_name": "Theirs", "updated_at": "2999-01-01T00:00:00.000+00:00"}))
    r = client.put(f"/api/menus/{menu['menu_id']}", json={"menu_name": "Mine"}, headers=admin_headers)
    assert r.status_code == 409 and "changed by someone else" in r.json()["detail"]
    assert stored(menu["menu_id"])["menu_name"] == "Theirs"


def test_repeating_the_update_after_a_409_works(client, admin_headers, monkeypatch):
    menu = make(client, admin_headers, "Stays", "/stays")
    interleave(monkeypatch, "get_menu_item",
               lambda item: table().put_item(Item={**item, "updated_at": "2999-01-01T00:00:00.000+00:00"}))
    assert client.put(f"/api/menus/{menu['menu_id']}", json={"menu_name": "Mine"}, headers=admin_headers).status_code == 409
    assert client.put(f"/api/menus/{menu['menu_id']}", json={"menu_name": "Mine"}, headers=admin_headers).status_code == 200
    assert stored(menu["menu_id"])["menu_name"] == "Mine"


def test_an_update_of_a_menu_deleted_meanwhile_is_still_404(client, admin_headers, monkeypatch):
    menu = make(client, admin_headers, "Stays", "/stays")
    interleave(monkeypatch, "get_menu_item",
               lambda item: table().delete_item(Key={"tenant_id": TENANT, "menu_id": item["menu_id"]}))
    r = client.put(f"/api/menus/{menu['menu_id']}", json={"menu_name": "Mine"}, headers=admin_headers)
    assert r.status_code == 404
    assert "Item" not in table().get_item(Key={"tenant_id": TENANT, "menu_id": menu["menu_id"]})


def test_a_menu_without_updated_at_can_still_be_updated(client, admin_headers):
    item = raw("old", name="Old")
    table().put_item(Item={k: v for k, v in item.items() if k != "updated_at"})
    r = client.put("/api/menus/old", json={"menu_name": "Renamed"}, headers=admin_headers)
    assert r.status_code == 200 and r.json()["menu_name"] == "Renamed" and r.json()["updated_at"]
    assert stored("old")["updated_at"]


def test_a_menu_without_updated_at_changed_meanwhile_is_a_409(client, admin_headers, monkeypatch):
    item = raw("old", name="Old")
    table().put_item(Item={k: v for k, v in item.items() if k != "updated_at"})
    interleave(monkeypatch, "get_menu_item", lambda i: table().put_item(Item={**i, "menu_name": "Theirs", "updated_at": "2999"}))
    assert client.put("/api/menus/old", json={"menu_name": "Mine"}, headers=admin_headers).status_code == 409
    assert stored("old")["menu_name"] == "Theirs"


def test_two_moves_that_would_make_a_loop_together_cannot_both_be_saved(client, admin_headers, monkeypatch):
    """A under B and B under A are each fine alone. If B moves under A while A's move is being checked,
    A's move is refused, so the tree never loops."""
    a = make(client, admin_headers, "A", "/a")["menu_id"]
    b = make(client, admin_headers, "B", "/b")["menu_id"]

    def b_moves_under_a(_items):
        item = stored(b)
        table().put_item(Item={**item, "parent_menu_id": a, "updated_at": "2999-01-01T00:00:00.000+00:00"})
    interleave(monkeypatch, "_items", b_moves_under_a)
    r = client.put(f"/api/menus/{a}", json={"parent_menu_id": b}, headers=admin_headers)
    assert r.status_code == 409
    assert stored(a)["parent_menu_id"] is None and stored(b)["parent_menu_id"] == a  # no loop


def test_a_move_under_a_parent_that_was_deleted_meanwhile_is_refused(client, admin_headers, monkeypatch):
    a = make(client, admin_headers, "A", "/a")["menu_id"]
    b = make(client, admin_headers, "B", "/b")["menu_id"]
    interleave(monkeypatch, "_items", lambda _i: table().delete_item(Key={"tenant_id": TENANT, "menu_id": b}))
    r = client.put(f"/api/menus/{a}", json={"parent_menu_id": b}, headers=admin_headers)
    assert r.status_code == 409
    assert stored(a)["parent_menu_id"] is None


def test_a_normal_move_and_move_back_still_work(client, admin_headers):
    a = make(client, admin_headers, "A", "/a")["menu_id"]
    b = make(client, admin_headers, "B", "/b")["menu_id"]
    r = client.put(f"/api/menus/{a}", json={"parent_menu_id": b}, headers=admin_headers)
    assert r.status_code == 200 and r.json()["parent_menu_id"] == b
    r = client.put(f"/api/menus/{a}", json={"parent_menu_id": None}, headers=admin_headers)
    assert r.status_code == 200 and r.json()["parent_menu_id"] is None
    assert stored(a)["parent_menu_id"] is None


def test_a_move_under_a_parent_without_updated_at_works(client, admin_headers):
    parent = raw("p", name="P")
    table().put_item(Item={k: v for k, v in parent.items() if k != "updated_at"})
    a = make(client, admin_headers, "A", "/a")["menu_id"]
    r = client.put(f"/api/menus/{a}", json={"parent_menu_id": "p"}, headers=admin_headers)
    assert r.status_code == 200 and stored(a)["parent_menu_id"] == "p"


def test_updates_made_one_after_another_all_succeed(client, admin_headers):
    menu = make(client, admin_headers, "Stays", "/stays")["menu_id"]
    for n in range(5):
        assert client.put(f"/api/menus/{menu}", json={"menu_name": f"Name {n}"}, headers=admin_headers).status_code == 200
    assert stored(menu)["menu_name"] == "Name 4"
