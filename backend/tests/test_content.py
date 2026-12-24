"""Website content (CMS) API: blocks, drafts and publishing, pictures in S3, and who may do what.
Everything runs against a mock AWS."""
import pytest

import config
import content_service
import database
import menu_service
import s3_service
import seed_content
import seed_menus
from database import AWSError

TENANT = config.DEFAULT_TENANT_ID
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
JPEG = b"\xff\xd8\xff\xe0" + b"1" * 32


@pytest.fixture()
def client(local_client, resources):
    content_service._urls.clear()
    return local_client


def make(client, headers, section="home", publish=False, **extra):
    body = {"section_name": section, "title": "Welcome", **extra}
    r = client.post("/api/content", json=body, headers=headers)
    assert r.status_code == 201, r.text
    block = r.json()
    if publish:
        r = client.post(f"/api/content/{block['content_id']}/publish", headers=headers)
        assert r.status_code == 200, r.text
        block = r.json()
    return block


def upload(client, headers, data=PNG, content_type="image/png", name="villa.png", alt="A villa"):
    r = client.post("/api/images", files={"image": (name, data, content_type)}, data={"alt": alt}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def keys():
    listed = database.get_s3().list_objects_v2(Bucket=config.S3_BUCKET)
    return sorted(o["Key"] for o in listed.get("Contents", []))


def public(client, **params):
    r = client.get("/api/content", params=params)
    assert r.status_code == 200, r.text
    return r.json()


# ------------------------------------------------------------------ blocks

def test_a_new_block_is_a_draft_that_visitors_do_not_see(client, admin_headers):
    block = make(client, admin_headers, subtitle="Introducing", button_text="Book", button_url="/book-now")
    assert block["status"] == "draft" and block["visible"] and not block["has_changes"]
    assert block["tenant_id"] == TENANT and block["display_order"] == 0 and block["section_type"] == "text"
    assert public(client, section_name="home") == []
    assert client.get(f"/api/content/{block['content_id']}").status_code == 404


def test_it_is_stored_in_its_own_table_and_not_with_customers(client, admin_headers):
    block = make(client, admin_headers)
    stored = database.get_dynamodb().Table(config.CONTENT_TABLE).get_item(
        Key={"tenant_id": TENANT, "content_id": block["content_id"]})["Item"]
    assert stored["title"] == "Welcome" and stored["item_type"] == "content" and "published" not in stored
    assert database.get_dynamodb().Table(config.DYNAMODB_TABLE).scan_all() == []


def test_publish_edit_and_publish_again(client, admin_headers):
    block = make(client, admin_headers, publish=True, description="Old text")
    cid = block["content_id"]
    assert [b["title"] for b in public(client, section_name="home")] == ["Welcome"]

    edited = client.put(f"/api/content/{cid}", json={"title": "New heading"}, headers=admin_headers).json()
    assert edited["has_changes"] and edited["status"] == "published" and edited["description"] == "Old text"
    assert public(client)[0]["title"] == "Welcome"  # the website still shows what was published

    preview = client.get("/api/content/preview", params={"section_name": "home"}, headers=admin_headers).json()
    assert preview[0]["title"] == "New heading"

    published = client.post(f"/api/content/{cid}/publish", headers=admin_headers).json()
    assert not published["has_changes"]
    assert public(client)[0]["title"] == "New heading"


def test_unpublish_hide_and_delete(client, admin_headers):
    cid = make(client, admin_headers, publish=True)["content_id"]
    assert client.put(f"/api/content/{cid}/visibility", json={"visible": False}, headers=admin_headers).status_code == 200
    assert public(client) == [] and client.get(f"/api/content/{cid}").status_code == 404
    client.put(f"/api/content/{cid}/visibility", json={"visible": True}, headers=admin_headers)
    assert len(public(client)) == 1

    draft = client.post(f"/api/content/{cid}/unpublish", headers=admin_headers).json()
    assert draft["status"] == "draft" and public(client) == []

    assert client.delete(f"/api/content/{cid}", headers=admin_headers).status_code == 204
    assert client.get("/api/content", headers=admin_headers).json() == []
    assert client.delete(f"/api/content/{cid}", headers=admin_headers).status_code == 404


def test_order_and_publishing_a_whole_page(client, admin_headers):
    ids = [make(client, admin_headers, "services", title=t)["content_id"] for t in ("A", "B", "C")]
    r = client.post("/api/content/publish", json={"section_name": "services"}, headers=admin_headers)
    assert r.json() == {"published": 3}
    r = client.put("/api/content/order", json={"ids": [ids[2], ids[0], ids[1]]}, headers=admin_headers)
    assert r.status_code == 200 and [b["title"] for b in r.json()] == ["C", "A", "B"]
    assert [b["title"] for b in public(client, section_name="services")] == ["C", "A", "B"]
    assert not any(b["has_changes"] for b in r.json())  # order takes effect at once
    # naming only some of the page's blocks is refused
    assert client.put("/api/content/order", json={"ids": ids[:2]}, headers=admin_headers).status_code == 409


def test_sections_and_sub_pages_are_kept_apart(client, admin_headers):
    seed_menus.seed(TENANT)
    shimla = next(m for m in menu_service.list_menus(TENANT) if m.menu_name == "Shimla")
    make(client, admin_headers, "location", publish=True, page_key=shimla.menu_id, title="Shimla stays")
    make(client, admin_headers, "location", publish=True, title="All places")
    make(client, admin_headers, "car", publish=True, title="Cars")
    assert [b["title"] for b in public(client, section_name="location", page_key=shimla.menu_id)] == ["Shimla stays"]
    assert [b["title"] for b in public(client, section_name="location", page_key="")] == ["All places"]
    assert len(client.get("/api/content/section/location").json()) == 2
    assert client.get("/api/content/section/nowhere").status_code == 404
    assert client.get("/api/content", params={"section_name": "nowhere"}).status_code == 422


@pytest.mark.parametrize("body", [
    {"section_name": "home"},                                               # nothing in it
    {"section_name": "nowhere", "title": "x"},
    {"section_name": "home", "title": "x" * 151},
    {"section_name": "home", "title": "x", "button_url": "javascript:alert(1)"},
    {"section_name": "home", "title": "x", "button_url": "//evil.example"},
    {"section_name": "home", "title": "x", "section_type": "script"},
    {"section_name": "home", "title": "x", "page_key": "abc"},              # home has no sub-pages
    {"section_name": "car", "title": "x", "page_key": "no-such-menu"},
    {"section_name": "home", "title": "x", "images": [{"image_id": "gone"}]},
    {"section_name": "home", "title": "x", "background_image_id": "gone"},
    {"section_name": "home", "title": "x", "display_order": -1},
    {"section_name": "home", "title": "x", "details": ["d"] * 31},
    {"section_name": "home", "title": "bad\u0000text"},
    {"section_name": "home", "title": "x", "tenant_id": "other"},
])
def test_invalid_content_is_refused(client, admin_headers, body):
    r = client.post("/api/content", json=body, headers=admin_headers)
    assert r.status_code == 422, (body, r.text)
    assert client.get("/api/content", headers=admin_headers).json() == []


def test_a_block_cannot_be_emptied(client, admin_headers):
    cid = make(client, admin_headers)["content_id"]
    r = client.put(f"/api/content/{cid}", json={"title": ""}, headers=admin_headers)
    assert r.status_code == 422


def test_a_change_made_meanwhile_is_not_overwritten(client, admin_headers, monkeypatch):
    cid = make(client, admin_headers)["content_id"]
    stale = content_service._block(TENANT, cid)
    client.put(f"/api/content/{cid}", json={"title": "First"}, headers=admin_headers)
    monkeypatch.setattr(content_service, "_block", lambda *_: dict(stale))
    r = client.put(f"/api/content/{cid}", json={"title": "Second"}, headers=admin_headers)
    assert r.status_code == 409


# ------------------------------------------------------------------ who may do what

ADMIN_CALLS = [
    ("post", "/api/content", {"json": {"section_name": "home", "title": "x"}}),
    ("put", "/api/content/abc", {"json": {"title": "x"}}),
    ("delete", "/api/content/abc", {}),
    ("put", "/api/content/abc/visibility", {"json": {"visible": False}}),
    ("put", "/api/content/order", {"json": {"ids": ["abc"]}}),
    ("post", "/api/content/abc/publish", {}),
    ("post", "/api/content/abc/unpublish", {}),
    ("post", "/api/content/publish", {"json": {"section_name": "home"}}),
    ("get", "/api/content/preview?section_name=home", {}),
    ("get", "/api/images", {}),
    ("post", "/api/images", {"files": {"image": ("a.png", PNG, "image/png")}}),
    ("put", "/api/images/abc", {"data": {"alt": "x"}}),
    ("delete", "/api/images/abc", {}),
]


@pytest.mark.parametrize("method,path,arguments", ADMIN_CALLS)
def test_visitors_and_regular_users_cannot_manage_content(client, make_user, method, path, arguments):
    assert getattr(client, method)(path, **arguments).status_code == 401
    _, user = make_user()
    assert getattr(client, method)(path, headers=user, **arguments).status_code == 403
    assert content_service.list_content(TENANT) == [] and keys() == []


def test_a_regular_user_reads_only_what_is_published(client, admin_headers, make_user):
    make(client, admin_headers, title="Draft only")
    _, user = make_user()
    assert client.get("/api/content", headers=user).json() == []


def test_another_tenants_administrator_cannot_reach_this_content(client, admin_headers):
    cid = make(client, admin_headers, publish=True)["content_id"]
    for call in (lambda: content_service.get_content("other", cid),
                 lambda: content_service.delete_content("other", cid),
                 lambda: content_service.publish("other", cid)):
        with pytest.raises(content_service.ContentNotFoundError):
            call()
    assert content_service.list_content("other") == []


def test_visitors_get_no_keys_tenant_or_draft_fields(client, admin_headers):
    picture = upload(client, admin_headers)
    make(client, admin_headers, publish=True, images=[{"image_id": picture["image_id"], "caption": "Front"}])
    block = public(client)[0]
    assert not {"tenant_id", "status", "has_changes", "s3_key", "created_at"} & set(block)
    assert set(block["images"][0]) == {"image_id", "url", "caption", "alt"}
    assert block["images"][0]["caption"] == "Front" and "X-Amz-Signature" in block["images"][0]["url"] \
        or "Signature" in block["images"][0]["url"]


# ------------------------------------------------------------------ pictures

def test_upload_stores_the_file_in_s3_and_only_a_reference_in_dynamodb(client, admin_headers):
    picture = upload(client, admin_headers, name="..\\..\\evil/villa.png")
    assert picture["filename"] == "villa.png" and picture["size"] == len(PNG) and picture["used_in"] == []
    [key] = keys()
    assert key.startswith(f"site/{TENANT}/") and key.endswith(".png")
    stored = database.get_s3().get_object(Bucket=config.S3_BUCKET, Key=key)
    assert stored["Body"].read() == PNG and stored["ContentType"] == "image/png"
    record = database.get_dynamodb().Table(config.CONTENT_TABLE).get_item(
        Key={"tenant_id": TENANT, "content_id": "image#" + picture["image_id"]})["Item"]
    assert record["s3_key"] == key and not any(isinstance(v, (bytes, bytearray)) for v in record.values())


def test_the_signed_address_stays_the_same_for_a_while(client, admin_headers):
    upload(client, admin_headers)
    first = client.get("/api/images", headers=admin_headers).json()[0]["url"]
    assert client.get("/api/images", headers=admin_headers).json()[0]["url"] == first


@pytest.mark.parametrize("name,data,content_type,status", [
    ("a.txt", b"hello", "text/plain", 415),
    ("a.svg", b"<svg/>", "image/svg+xml", 415),
    ("a.png", b"not really a png", "image/png", 415),
    ("a.png", b"", "image/png", 415),
])
def test_files_that_are_not_allowed_pictures_are_refused(client, admin_headers, name, data, content_type, status):
    r = client.post("/api/images", files={"image": (name, data, content_type)}, headers=admin_headers)
    assert r.status_code == status, r.text
    assert keys() == []


def test_a_picture_that_is_too_large_is_refused(client, admin_headers, monkeypatch):
    monkeypatch.setattr(config, "MAX_IMAGE_SIZE_BYTES", 20)
    r = client.post("/api/images", files={"image": ("a.png", PNG, "image/png")}, headers=admin_headers)
    assert r.status_code == 413 and keys() == []


def test_an_s3_failure_stores_nothing(client, admin_headers, monkeypatch):
    monkeypatch.setattr(config, "S3_BUCKET", "no-such-bucket")
    r = client.post("/api/images", files={"image": ("a.png", PNG, "image/png")}, headers=admin_headers)
    assert r.status_code == 502 and "S3" in r.json()["detail"]
    monkeypatch.undo()
    assert client.get("/api/images", headers=admin_headers).json() == []


def test_a_database_failure_after_the_upload_removes_the_file_again(client, admin_headers, monkeypatch):
    def fail(*args, **kwargs):
        raise AWSError("DynamoDB is busy. Please try again.")
    monkeypatch.setattr(content_service, "_put", fail)
    r = client.post("/api/images", files={"image": ("a.png", PNG, "image/png")}, headers=admin_headers)
    assert r.status_code == 502 and keys() == []


def test_replacing_a_picture_changes_it_everywhere_and_removes_the_old_file(client, admin_headers):
    picture = upload(client, admin_headers)
    make(client, admin_headers, publish=True, background_image_id=picture["image_id"])
    old_url, [old_key] = public(client)[0]["background_image"]["url"], keys()
    r = client.put(f"/api/images/{picture['image_id']}", files={"image": ("new.jpg", JPEG, "image/jpeg")},
                   data={"alt": "New view"}, headers=admin_headers)
    assert r.status_code == 200, r.text
    assert r.json()["content_type"] == "image/jpeg" and r.json()["alt"] == "New view" and len(r.json()["used_in"]) == 1
    [new_key] = keys()
    assert new_key != old_key and new_key.endswith(".jpg")
    assert public(client)[0]["background_image"]["url"] != old_url


def test_a_failed_replacement_keeps_the_old_picture(client, admin_headers, monkeypatch):
    picture = upload(client, admin_headers)
    before = keys()

    def fail(*args, **kwargs):
        raise AWSError("AWS error during S3 upload: InternalError")
    monkeypatch.setattr(s3_service, "upload_image", fail)
    r = client.put(f"/api/images/{picture['image_id']}", files={"image": ("n.jpg", JPEG, "image/jpeg")},
                   headers=admin_headers)
    assert r.status_code == 502 and keys() == before


def test_a_used_picture_cannot_be_deleted_while_draft_or_live_content_uses_it(client, admin_headers):
    picture = upload(client, admin_headers)
    image_id = picture["image_id"]
    cid = make(client, admin_headers, publish=True, images=[{"image_id": image_id}])["content_id"]
    assert client.delete(f"/api/images/{image_id}", headers=admin_headers).status_code == 409

    # taken out of the working copy, but the published page still shows it
    client.put(f"/api/content/{cid}", json={"images": []}, headers=admin_headers)
    assert client.delete(f"/api/images/{image_id}", headers=admin_headers).status_code == 409
    assert len(public(client)[0]["images"]) == 1

    client.post(f"/api/content/{cid}/publish", headers=admin_headers)
    assert client.delete(f"/api/images/{image_id}", headers=admin_headers).status_code == 204
    assert keys() == [] and client.get("/api/images", headers=admin_headers).json() == []


def test_deleting_content_keeps_its_picture_in_the_library(client, admin_headers):
    picture = upload(client, admin_headers)
    cid = make(client, admin_headers, images=[{"image_id": picture["image_id"]}])["content_id"]
    client.delete(f"/api/content/{cid}", headers=admin_headers)
    assert len(keys()) == 1
    assert client.get("/api/images", headers=admin_headers).json()[0]["used_in"] == []


def test_customer_pictures_are_left_alone(client, admin_headers):
    r = client.post("/customers", data={"name": "A", "email": "a@example.com", "mobile": "9000000001"},
                    files={"image": ("c.png", PNG, "image/png")}, headers=admin_headers)
    assert r.status_code == 201, r.text
    picture = upload(client, admin_headers)
    client.delete(f"/api/images/{picture['image_id']}", headers=admin_headers)
    assert [k.split("/")[0] for k in keys()] == ["customers"]


# ------------------------------------------------------------------ the first load of the site's text

def test_seeding_publishes_the_current_text_once(client, admin_headers):
    seed_menus.seed(TENANT)
    seed_menus.add_dropdowns(TENANT)
    preview = seed_content.seed(TENANT, apply=False)
    assert preview and content_service.list_content(TENANT) == []
    added = seed_content.seed(TENANT)
    assert added == preview and "home - main page" in added and "location - Shimla" in added
    assert "car - With Driver" in added
    home = public(client, section_name="home")
    assert home[0]["title"] == "SS Home Stay" and home[0]["subtitle"] == "Introducing"
    assert seed_content.seed(TENANT) == []  # a second run adds nothing
    assert len(content_service.list_content(TENANT)) == len(added)


def test_seeding_leaves_an_edited_page_alone(client, admin_headers):
    make(client, admin_headers, title="My own heading")
    assert "home - main page" not in seed_content.seed(TENANT)
    assert [b.title for b in content_service.list_content(TENANT, "home")] == ["My own heading"]
