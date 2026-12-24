"""Listings (locations, cars, tours, services): their fields, addresses, menu entries, images,
ordering and seeding. Everything runs against a mock AWS."""
import pytest

import config
import content_service
import database
import menu_service
import seed_content
import seed_listings
import seed_menus
from test_content import TENANT, client, keys, make, public, upload  # noqa: F401 - client is a fixture


@pytest.fixture()
def site(client, admin_headers):  # noqa: F811
    """The website's real menus, with the Location and Car dropdowns."""
    seed_menus.seed(TENANT)
    seed_menus.add_dropdowns(TENANT)
    return client


def item(client, headers, section="location", title="Goa", publish=False, **extra):
    return make(client, headers, section=section, publish=publish, section_type="item", title=title, **extra)


def menus():
    found = menu_service.list_menus(TENANT)
    names = {m.menu_id: m.menu_name for m in found}
    return {m.menu_name: (names.get(m.parent_menu_id), m.menu_url, m.status) for m in found}


def act(client, headers, block, action):
    r = client.post(f"/api/content/{block['content_id']}/{action}", headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


def lookup(client, path):
    return client.get("/api/content/lookup", params={"path": path})


def change(client, headers, block, **fields):
    return client.put(f"/api/content/{block['content_id']}", json=fields, headers=headers)


def test_each_kind_has_its_own_facts_and_an_address(site, admin_headers):
    car = item(site, admin_headers, "car", "Luxury Car (7 seats)", publish=True, price="From 5,000",
               details=["Driver"], attributes={"category": "SUV", "seats": "7", "availability": "available"})
    assert car["slug"] == "luxury-car-7-seats" and car["url"] == "/cars/luxury-car-7-seats"
    tour = item(site, admin_headers, "tour", "Hill Station Packages", publish=True,
                attributes={"destination": "Shimla", "duration": "4 days"})
    assert tour["url"] == "/tours/hill-station-packages"
    place = item(site, admin_headers, "location", "Zürich Stay", publish=True, attributes={"address": "Mall Road"})
    assert place["url"] == "/locations/zurich-stay"
    [shown] = public(site, section_name="car")
    assert shown["attributes"] == {"category": "SUV", "seats": "7", "availability": "available"}
    assert shown["price"] == "From 5,000" and shown["details"] == ["Driver"]


def test_a_location_is_filed_under_a_city_and_may_be_an_attraction(site, admin_headers):
    fort = item(site, admin_headers, "location", "Golconda Fort", publish=True,
                attributes={"city": "Hyderabad", "kind": "attraction", "address": "Ibrahim Bagh"})
    stay = item(site, admin_headers, "location", "Lake View", publish=True, attributes={"city": "Hyderabad", "kind": ""})
    shown = {b["title"]: b["attributes"] for b in public(site, section_name="location")}
    assert shown["Golconda Fort"] == {"city": "Hyderabad", "kind": "attraction", "address": "Ibrahim Bagh"}
    assert shown["Lake View"] == {"city": "Hyderabad"}  # an empty value is not stored
    assert fort["content_id"] != stay["content_id"]
    # the city moves with an edit, and only once it is published again
    r = site.put(f"/api/content/{fort['content_id']}", headers=admin_headers,
                 json={"attributes": {"city": "Delhi", "kind": "attraction"}})
    assert r.status_code == 200
    assert {b["title"]: b["attributes"]["city"] for b in public(site, section_name="location")}["Golconda Fort"] == "Hyderabad"
    act(site, admin_headers, fort, "publish")
    assert {b["title"]: b["attributes"]["city"] for b in public(site, section_name="location")}["Golconda Fort"] == "Delhi"


@pytest.mark.parametrize("body, message", [
    ({"section_name": "about", "title": "X"}, "Location, Car, Tour or Services"),
    ({"section_name": "car", "title": ""}, "name"),
    ({"section_name": "tour", "title": "X", "attributes": {"seats": "4"}}, "no 'seats' field"),
    ({"section_name": "car", "title": "X", "attributes": {"seats": "many"}}, "Seating"),
    ({"section_name": "car", "title": "X", "attributes": {"availability": "maybe"}}, "Availability"),
    ({"section_name": "location", "title": "X", "attributes": {"kind": "museum"}}, "Type must be"),
    ({"section_name": "car", "title": "X", "attributes": {"colour": "red"}}, "Unknown"),
    ({"section_name": "car", "title": "X", "slug": "No Spaces"}, "hyphens"),
    ({"section_name": "car", "title": "X", "custom_url": "javascript:alert(1)"}, "Menu URL"),
    ({"section_name": "car", "title": "X", "custom_url": "/book-now"}, "belongs to a page"),
    ({"section_name": "car", "title": "X", "custom_url": "/admin/content"}, "belongs to a page"),
])
def test_bad_listings_are_refused(site, admin_headers, body, message):
    r = site.post("/api/content", json={"section_type": "item", **body}, headers=admin_headers)
    assert r.status_code == 422 and message in r.text, r.text


def test_names_and_addresses_stay_unique(site, admin_headers):
    first = item(site, admin_headers, title="Goa", custom_url="/goa")
    second = item(site, admin_headers, title="Goa")
    assert (first["slug"], second["slug"]) == ("goa", "goa-2")
    assert change(site, admin_headers, second, slug="goa").status_code == 422
    assert change(site, admin_headers, second, custom_url="/GOA/").status_code == 422
    # emptying the slug makes one again
    assert change(site, admin_headers, second, slug="").json()["slug"] == "goa-2"
    block = make(site, admin_headers, section="location", section_type="text")
    assert change(site, admin_headers, block, section_type="item").status_code == 422
    assert change(site, admin_headers, first, section_type="text").status_code == 422


def test_lookup_finds_published_listings_only(site, admin_headers):
    block = item(site, admin_headers, custom_url="/goa-trip")
    assert lookup(site, "/goa-trip").status_code == 404 == lookup(site, "/locations/goa").status_code
    act(site, admin_headers, block, "publish")
    for path in ("/goa-trip", "/Goa-Trip/?x=1", "/locations/goa"):
        assert lookup(site, path).json()["content_id"] == block["content_id"], path
    # an unpublished rename does not move the public page
    assert change(site, admin_headers, block, slug="south-goa", custom_url="").status_code == 200
    assert lookup(site, "/goa-trip").status_code == 200 and lookup(site, "/locations/south-goa").status_code == 404
    act(site, admin_headers, block, "publish")
    assert lookup(site, "/locations/south-goa").status_code == 200 and lookup(site, "/goa-trip").status_code == 404
    site.put(f"/api/content/{block['content_id']}/visibility", json={"visible": False}, headers=admin_headers)
    assert lookup(site, "/locations/south-goa").status_code == 404


def test_the_navigation_bar_follows_what_is_published(site, admin_headers):
    block = item(site, admin_headers, title="Goa", in_menu=True)
    assert "Goa" not in menus()  # a draft is nowhere on the website
    block = act(site, admin_headers, block, "publish")
    assert menus()["Goa"] == ("Location", "/locations/goa", "active")
    # renaming shows once it is published
    change(site, admin_headers, block, title="North Goa")
    assert "Goa" in menus()
    act(site, admin_headers, block, "publish")
    assert "Goa" not in menus() and menus()["North Goa"] == ("Location", "/locations/goa", "active")
    site.put(f"/api/content/{block['content_id']}/visibility", json={"visible": False}, headers=admin_headers)
    assert menus()["North Goa"][2] == "inactive"
    site.put(f"/api/content/{block['content_id']}/visibility", json={"visible": True}, headers=admin_headers)
    assert menus()["North Goa"][2] == "active"
    act(site, admin_headers, block, "unpublish")
    assert menus()["North Goa"][2] == "inactive"
    act(site, admin_headers, block, "publish")
    change(site, admin_headers, block, in_menu=False)
    act(site, admin_headers, block, "publish")
    assert menus()["North Goa"][2] == "inactive"
    assert site.delete(f"/api/content/{block['content_id']}", headers=admin_headers).status_code == 204
    assert "North Goa" not in menus() and "Dehradun" in menus()


def test_an_existing_menu_is_adopted_not_duplicated(site, admin_headers):
    before = len(menu_service.list_menus(TENANT))
    item(site, admin_headers, title="Shimla", custom_url="/shimla", in_menu=True, publish=True)
    assert len(menu_service.list_menus(TENANT)) == before


def test_without_a_parent_menu_publishing_says_what_to_do(client, admin_headers):
    block = item(client, admin_headers, "tour", "Family Tour", in_menu=True)
    r = client.post(f"/api/content/{block['content_id']}/publish", headers=admin_headers)
    assert r.status_code == 422 and "/tour menu" in r.text
    change(client, admin_headers, block, in_menu=False)
    act(client, admin_headers, block, "publish")


def test_deleting_a_listing_can_take_its_unshared_images(site, admin_headers):
    mine, shared = upload(site, admin_headers, name="a.png"), upload(site, admin_headers, name="b.png")
    block = item(site, admin_headers, images=[{"image_id": mine["image_id"]}, {"image_id": shared["image_id"]}])
    make(site, admin_headers, section="about", images=[{"image_id": shared["image_id"]}])
    r = site.delete(f"/api/content/{block['content_id']}", params={"delete_images": True}, headers=admin_headers)
    assert r.status_code == 204
    left = site.get("/api/images", headers=admin_headers).json()
    assert [i["image_id"] for i in left] == [shared["image_id"]] and len(keys()) == 1


def test_deleting_keeps_images_unless_asked(site, admin_headers):
    picture = upload(site, admin_headers)
    block = item(site, admin_headers, images=[{"image_id": picture["image_id"]}])
    site.delete(f"/api/content/{block['content_id']}", headers=admin_headers)
    assert len(keys()) == 1 and len(site.get("/api/images", headers=admin_headers).json()) == 1


def test_listings_are_ordered_and_published_apart_from_page_blocks(site, admin_headers):
    text = make(site, admin_headers, section="tour", section_type="text")
    first, second = item(site, admin_headers, "tour", "One"), item(site, admin_headers, "tour", "Two")
    r = site.put("/api/content/order", json={"ids": [second["content_id"], first["content_id"]]}, headers=admin_headers)
    assert r.status_code == 200, r.text
    r = site.post("/api/content/publish", json={"section_name": "tour"}, headers=admin_headers)
    assert r.json() == {"published": 1}  # the text block; listings are published one by one
    act(site, admin_headers, first, "publish")
    act(site, admin_headers, second, "publish")
    assert [b["title"] for b in public(site, section_name="tour") if b["section_type"] == "item"] == ["Two", "One"]
    mixed = [text["content_id"], first["content_id"]]
    assert site.put("/api/content/order", json={"ids": mixed}, headers=admin_headers).status_code == 409


def test_the_list_can_be_read_in_pages(site, admin_headers):
    for name in ("A", "B", "C"):
        item(site, admin_headers, "services", name, publish=True)
    r = site.get("/api/content", params={"section_name": "services", "limit": 2, "offset": 2})
    assert [b["title"] for b in r.json()] == ["C"] and r.headers["X-Total-Count"] == "3"
    assert site.get("/api/content", params={"limit": 0}).status_code == 422


def test_only_an_administrator_manages_listings(site, admin_headers):
    block = item(site, admin_headers)
    assert site.post("/api/content", json={"section_name": "car", "section_type": "item", "title": "X"}).status_code == 401
    assert site.delete(f"/api/content/{block['content_id']}", params={"delete_images": True}).status_code == 401


def test_a_block_published_before_the_new_fields_is_not_marked_as_edited(client, admin_headers):
    block = make(client, admin_headers, publish=True)
    table = database.get_dynamodb().Table(config.CONTENT_TABLE)
    key = {"tenant_id": TENANT, "content_id": block["content_id"]}
    stored = table.get_item(Key=key)["Item"]
    for version in (stored, stored["published"]):
        for field in ("slug", "custom_url", "in_menu"):
            version.pop(field, None)
        version["content_data"].pop("attributes", None)
    table.put_item(Item=stored)
    again = client.get(f"/api/content/{block['content_id']}", headers=admin_headers).json()
    assert again["status"] == "published" and again["has_changes"] is False


def test_seeding_makes_listings_without_changing_menus_and_can_be_undone(site, admin_headers):
    seed_content.seed(TENANT)
    before = menus()
    assert len(seed_listings.seed(TENANT, apply=False)) == 9
    assert content_service.list_content(TENANT, "location", "") != []
    assert len(seed_listings.seed(TENANT)) == 9
    assert seed_listings.seed(TENANT) == [] and menus() == before
    shimla = lookup(site, "/shimla").json()
    assert shimla["title"] == "Shimla" and "Himachal" in shimla["description"]
    assert lookup(site, "/locations/shimla").json()["content_id"] == shimla["content_id"]
    assert lookup(site, "/car-rental").json()["section_name"] == "car"
    assert seed_listings.undo(TENANT) == 9 and menus() == before
    assert lookup(site, "/shimla").status_code == 404


def test_deleting_a_seeded_listing_removes_its_menu_and_page_content(site, admin_headers):
    seed_content.seed(TENANT)
    seed_listings.seed(TENANT)
    shimla = lookup(site, "/shimla").json()
    pages = {b.page_key for b in content_service.list_content(TENANT, "location") if b.page_key}
    site.delete(f"/api/content/{shimla['content_id']}", headers=admin_headers)
    assert "Shimla" not in menus()
    assert len({b.page_key for b in content_service.list_content(TENANT, "location") if b.page_key}) == len(pages) - 1
