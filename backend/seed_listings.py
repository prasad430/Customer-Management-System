"""Turn the places and car services already in the navigation bar into listings.

    python seed_listings.py                 preview: list what would be added (writes nothing)
    python seed_listings.py --apply         add and publish them
    python seed_listings.py --undo          remove the listings this script added (menus stay)
    python seed_listings.py --tenant acme   for another tenant

For every submenu of Location and of Car it makes one listing with the menu's name, the text
published on that page, and the menu's own address, so the links stay as they are. The menus are not
changed. An address that already has a listing is skipped, so running it again adds nothing.
"""
import argparse

import config
import content_service
import menu_service
from content_models import ContentCreate

_SOURCES = {"location": "/location", "car": "/car"}


def _missing(tenant_id: str) -> list[dict]:
    """The listings that do not exist yet, in menu order."""
    menus = menu_service.list_menus(tenant_id)
    blocks = content_service.list_content(tenant_id)
    taken = {content_service.route_of(b.url) for b in blocks if b.section_type == "item"}
    pages = {(b.section_name, b.page_key): b for b in blocks if b.section_type == "hero" and b.status == "published"}
    found = []
    for section, route in _SOURCES.items():
        parent = next((m for m in menus if not m.parent_menu_id and content_service.route_of(m.menu_url) == route), None)
        children = [m for m in menus if parent and m.parent_menu_id == parent.menu_id and m.status == "active"]
        for order, menu in enumerate(children):
            if not menu.menu_url.startswith("/") or content_service.route_of(menu.menu_url) in taken:
                continue
            page = pages.get((section, menu.menu_id))
            fields = dict(section_name=section, title=menu.menu_name, custom_url=menu.menu_url,
                          display_order=order, in_menu=True)
            if page:
                pictures = ([page.background_image] if page.background_image else []) + page.images
                fields.update(description=page.description, body=page.body, price=page.price, details=page.details,
                              images=[{"image_id": p.image_id, "caption": p.caption} for p in pictures][:20])
            found.append({"menu_id": menu.menu_id, "fields": fields})
    return found


def seed(tenant_id: str, apply: bool = True) -> list[str]:
    added = []
    for entry in _missing(tenant_id):
        fields = entry["fields"]
        if apply:
            block = content_service.create_content(tenant_id, ContentCreate(section_type="item", **fields),
                                                   extra={"menu_id": entry["menu_id"], "seeded": True})
            content_service.publish(tenant_id, block.content_id)
        added.append(f"{fields['section_name']} - {fields['title']} ({fields['custom_url']})")
    return added


def undo(tenant_id: str) -> int:
    return content_service.remove_seeded(tenant_id)


def main() -> None:
    parser = argparse.ArgumentParser(description="Make listings from the Location and Car submenus.")
    parser.add_argument("--tenant", default=config.DEFAULT_TENANT_ID)
    parser.add_argument("--apply", action="store_true", help="Write the listings (without this it only lists them).")
    parser.add_argument("--undo", action="store_true", help="Remove the listings this script added.")
    args = parser.parse_args()
    if args.undo:
        print(f"Removed {undo(args.tenant)} listings. The menus and page content are as they were.")
        return
    added = seed(args.tenant, apply=args.apply)
    if not added:
        print("Nothing to add: every Location and Car submenu already has a listing.")
        return
    print("Added and published:" if args.apply else "Would add (run again with --apply):")
    for line in added:
        print("  " + line)


if __name__ == "__main__":
    main()
