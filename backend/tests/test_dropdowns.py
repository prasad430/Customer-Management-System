"""The grouped navigation: seed_menus --dropdowns (preview, apply, backup, restore) on a mock AWS."""
import json

import pytest

import config
import create_resources
import seed_menus

TENANT = config.DEFAULT_TENANT_ID


@pytest.fixture()
def flat():
    """The original flat menus, as a website made before the dropdowns has them."""
    create_resources.create_menus_table()
    seed_menus.seed(TENANT)


def tree(client, headers=None):
    """[(name, [submenu names])] as the API lists them."""
    menus = client.get("/api/menus", headers=headers or {}).json()
    return [(m["menu_name"], [c["menu_name"] for c in menus if c["parent_menu_id"] == m["menu_id"]])
            for m in menus if not m["parent_menu_id"]]


GROUPED = [
    ("Home", []), ("About Us", []),
    ("Location", ["Dehradun", "Chandigarh", "Shimla", "Delhi", "Hyderabad"]),
    ("Car", ["Car Rental", "Self Drive Cars", "With Driver", "Luxury Cars"]),
    ("Tour", []), ("Book Now", []), ("Request a Quote", []), ("Login", []), ("Register", []),
]


def test_preview_writes_nothing(flat, local_client, admin_headers):
    before = local_client.get("/api/menus", headers=admin_headers).json()
    changes = seed_menus.add_dropdowns(TENANT, apply=False)
    assert "add 'Location' (/location)" in changes and "add 'Home' (/)" in changes
    assert local_client.get("/api/menus", headers=admin_headers).json() == before


def test_apply_gives_visitors_the_grouped_navigation_and_keeps_the_addresses(flat, local_client, admin_headers):
    old = {m["menu_name"]: (m["menu_id"], m["menu_url"]) for m in local_client.get("/api/menus").json()}
    preview = seed_menus.add_dropdowns(TENANT, apply=False)
    assert seed_menus.add_dropdowns(TENANT) == preview
    assert tree(local_client) == GROUPED
    new = {m["menu_name"]: (m["menu_id"], m["menu_url"]) for m in local_client.get("/api/menus").json()}
    assert all(new[name] == value for name, value in old.items())  # nothing replaced or re-addressed


def test_a_second_run_changes_nothing(flat):
    seed_menus.add_dropdowns(TENANT)
    assert seed_menus.add_dropdowns(TENANT) == []


def test_menus_made_by_hand_are_kept_and_an_orange_about_us_becomes_a_link(flat, local_client, admin_headers):
    about = next(m for m in local_client.get("/api/menus").json() if m["menu_name"] == "About Us")
    local_client.put(f"/api/menus/{about['menu_id']}", json={"style": "accent"}, headers=admin_headers)
    local_client.post("/api/menus", json={"menu_name": "Services", "menu_url": "/Service", "display_order": 8},
                      headers=admin_headers)
    seed_menus.add_dropdowns(TENANT)
    names = [name for name, _ in tree(local_client)]
    assert names == ["Home", "About Us", "Location", "Car", "Tour", "Services", "Book Now",
                     "Request a Quote", "Login", "Register"]
    styles = {m["menu_name"]: m["style"] for m in local_client.get("/api/menus").json()}
    assert styles["About Us"] == "link" and styles["Home"] == "accent"


def test_restore_puts_the_menus_back_exactly(flat, local_client, admin_headers, tmp_path):
    before = local_client.get("/api/menus", headers=admin_headers).json()
    changes, backup = seed_menus.apply_dropdowns(TENANT, tmp_path)
    assert changes and len(json.loads(backup.read_text(encoding="utf-8"))["created"]) == 6
    assert seed_menus.restore(backup) == (12, 6)
    assert local_client.get("/api/menus", headers=admin_headers).json() == before


def test_a_run_that_fails_half_way_can_be_restored_or_finished(flat, local_client, admin_headers, tmp_path, monkeypatch):
    before = local_client.get("/api/menus", headers=admin_headers).json()
    real, calls = seed_menus.menu_service.update_menu, []

    def fail_on_third(*args):
        calls.append(args)
        if len(calls) == 3:
            raise seed_menus.menu_service.AWSError("boom")
        return real(*args)

    monkeypatch.setattr(seed_menus.menu_service, "update_menu", fail_on_third)
    with pytest.raises(seed_menus.menu_service.AWSError):
        seed_menus.apply_dropdowns(TENANT, tmp_path)
    monkeypatch.setattr(seed_menus.menu_service, "update_menu", real)
    seed_menus.restore(next(tmp_path.glob("menus-backup-*.json")))
    assert local_client.get("/api/menus", headers=admin_headers).json() == before
    seed_menus.add_dropdowns(TENANT)
    assert tree(local_client) == GROUPED


def test_no_menus_means_nothing_to_do(tmp_path):
    create_resources.create_menus_table()
    assert seed_menus.apply_dropdowns(TENANT, tmp_path) == ([], None)
    assert list(tmp_path.iterdir()) == []
