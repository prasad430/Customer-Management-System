"""seed_menus --luxury: a Services menu and the Book Now dropdown, added to the grouped navigation
(preview, apply, backup, restore) on a mock AWS. It only ever adds; no menu is renamed or re-addressed."""
import pytest

import config
import create_resources
import seed_menus

TENANT = config.DEFAULT_TENANT_ID


@pytest.fixture()
def grouped():
    """The navigation as the dropdowns left it: what a website has before the luxury design."""
    create_resources.create_menus_table()
    seed_menus.seed(TENANT)
    seed_menus.add_dropdowns(TENANT)


def tree(client, headers=None):
    menus = client.get("/api/menus", headers=headers or {}).json()
    return [(m["menu_name"], [c["menu_name"] for c in sorted(menus, key=lambda c: c["display_order"])
                              if c["parent_menu_id"] == m["menu_id"]])
            for m in sorted(menus, key=lambda m: m["display_order"]) if not m["parent_menu_id"]]


def test_preview_writes_nothing(grouped, local_client, admin_headers):
    before = local_client.get("/api/menus", headers=admin_headers).json()
    changes = seed_menus.add_luxury(TENANT, apply=False)
    assert "add 'Services' (/services)" in changes
    assert "add 'Book a Car' (/book-now/car) under 'Book Now'" in changes
    assert local_client.get("/api/menus", headers=admin_headers).json() == before


def test_apply_adds_services_after_tour_and_the_book_now_dropdown(grouped, local_client):
    preview = seed_menus.add_luxury(TENANT, apply=False)
    assert seed_menus.add_luxury(TENANT) == preview
    names = [name for name, _ in tree(local_client)]
    assert names.index("Services") == names.index("Tour") + 1 and names.index("Services") < names.index("Book Now")
    assert dict(tree(local_client))["Book Now"] == ["Book a Stay", "Book a Car", "Book a Tour"]
    urls = {m["menu_name"]: m["menu_url"] for m in local_client.get("/api/menus").json()}
    assert urls["Services"] == "/services"
    assert (urls["Book a Stay"], urls["Book a Car"], urls["Book a Tour"]) == ("/book-now/stay", "/book-now/car", "/book-now/tour")


def test_nothing_that_exists_is_renamed_or_moved_to_another_address(grouped, local_client):
    old = {m["menu_id"]: (m["menu_name"], m["menu_url"], m["parent_menu_id"]) for m in local_client.get("/api/menus").json()}
    seed_menus.add_luxury(TENANT)
    new = {m["menu_id"]: (m["menu_name"], m["menu_url"], m["parent_menu_id"]) for m in local_client.get("/api/menus").json()}
    assert all(new[menu_id] == value for menu_id, value in old.items())


def test_a_second_run_changes_nothing(grouped):
    seed_menus.add_luxury(TENANT)
    assert seed_menus.add_luxury(TENANT) == []


def test_an_existing_services_menu_is_kept_not_duplicated(grouped, local_client, admin_headers):
    local_client.post("/api/menus", json={"menu_name": "Services", "menu_url": "/Service", "display_order": 8},
                      headers=admin_headers)
    seed_menus.add_luxury(TENANT)
    assert [n for n, _ in tree(local_client)].count("Services") == 1
    assert dict(tree(local_client))["Book Now"] == ["Book a Stay", "Book a Car", "Book a Tour"]


def test_restore_puts_the_menus_back_exactly(grouped, local_client, admin_headers, tmp_path):
    before = sorted(local_client.get("/api/menus", headers=admin_headers).json(), key=lambda m: m["menu_id"])
    changes, backup = seed_menus.apply_dropdowns(TENANT, tmp_path, seed_menus.add_luxury)
    assert changes and backup is not None
    assert "Services" in [n for n, _ in tree(local_client)]
    put_back, deleted = seed_menus.restore(backup)
    after = sorted(local_client.get("/api/menus", headers=admin_headers).json(), key=lambda m: m["menu_id"])
    assert deleted == 4 and put_back == len(before)  # Services, and the three Book Now submenus
    assert after == before


def test_no_menus_means_nothing_to_do():
    create_resources.create_menus_table()
    assert seed_menus.add_luxury(TENANT) == []
