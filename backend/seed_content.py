"""Put the text the website already shows into the content table, so it can be edited from the admin page.

    python seed_content.py                 preview: list what would be added (writes nothing)
    python seed_content.py --apply         add and publish it
    python seed_content.py --tenant acme   for another tenant

Run it once, after create_resources.py --content. A page that already has any content, published or
not, is left alone, so it never overwrites or duplicates anything. The published text is the text the
pages showed before, so the website looks the same afterwards. To undo, delete the blocks on the
admin page (Content Management): pages with nothing published show their built-in text again.
"""
import argparse

import config
import content_service
import menu_service
from content_models import ContentCreate

CAR = ("Need a car for the airport, a day in the city or a longer trip? Send us your route and dates, "
       "and we will reply with the options and the price.")
TOUR = ("Planning a trip and want it organised for you? Tell us where you would like to go, for how long "
        "and with how many people, and we will suggest a tour and its price.")
ABOUT = ("SS Home Stay arranges homestays and villa stays for travellers, with car hire and tour "
         "arrangements to go with them. Tell us where you are going and when, and we come back with "
         "the options and a price.")
PLACES = {
    "/dehradun": "Dehradun, the capital of Uttarakhand, sits in the Doon Valley at the foothills of the Himalayas and is the usual gateway to Mussoorie and Rishikesh.",
    "/chandigarh": "Chandigarh, a planned city and the shared capital of Punjab and Haryana, is known for its wide green sectors and the architecture of Le Corbusier.",
    "/shimla": "Shimla, the capital of Himachal Pradesh, is a hill station in the Himalayan foothills, known for its colonial-era buildings and mountain views.",
    "/delhi": "Delhi, India's capital, combines historic monuments with a busy modern city and is the main arrival point for travel across north India.",
    "/hyderabad": "Hyderabad, the capital of Telangana, is known for the Charminar, its pearls and its biryani.",
}


def _route(url: str) -> str:
    return url.split("?")[0].rstrip("/").lower() or "/"


def pages(tenant_id: str) -> list[dict]:
    """The blocks the website's current text amounts to. A heading left empty means the page is headed
    by its menu's name, so renaming the menu still renames the page."""
    found = [
        dict(section_name="home", title="SS Home Stay", subtitle="Introducing"),
        dict(section_name="about", description=ABOUT),
        dict(section_name="location", description="Choose where to go next."),
        dict(section_name="car", description=CAR),
        dict(section_name="tour", description=TOUR),
        dict(section_name="book", description="Tell us where and when. We will get back to you with availability and a price."),
        dict(section_name="quote", description="Tell us what you need and we will send you a price."),
    ]
    menus = menu_service.list_menus(tenant_id)
    routes = {m.menu_id: _route(m.menu_url) for m in menus}
    for menu in menus:
        route, parent = routes[menu.menu_id], routes.get(menu.parent_menu_id or "")
        if route in PLACES:
            found.append(dict(section_name="location", page_key=menu.menu_id, description=PLACES[route]))
        elif parent == "/car":
            found.append(dict(section_name="car", page_key=menu.menu_id, description=(
                f"Interested in {menu.menu_name}? Send us your route and dates, and we will reply with "
                "the options and the price.")))
    return found


def seed(tenant_id: str, apply: bool = True) -> list[str]:
    """Add and publish the missing page headings. Returns the pages added (or that would be)."""
    has_content = {(b.section_name, b.page_key) for b in content_service.list_content(tenant_id)}
    names = {m.menu_id: m.menu_name for m in menu_service.list_menus(tenant_id)}
    added = []
    for fields in pages(tenant_id):
        key = (fields["section_name"], fields.get("page_key", ""))
        if key in has_content:
            continue
        if apply:
            if not fields.get("title") and not fields.get("description"):
                continue
            block = content_service.create_content(tenant_id, ContentCreate(section_type="hero", **fields))
            content_service.publish(tenant_id, block.content_id)
        added.append(f"{key[0]} - {names.get(key[1], 'main page')}")
    return added


def main() -> None:
    parser = argparse.ArgumentParser(description="Load the website's current text into the content table.")
    parser.add_argument("--tenant", default=config.DEFAULT_TENANT_ID)
    parser.add_argument("--apply", action="store_true", help="Write the content (without this it only lists it).")
    args = parser.parse_args()
    added = seed(args.tenant, apply=args.apply)
    if not added:
        print("Nothing to add: every page already has content.")
        return
    print(("Added and published:" if args.apply else "Would add (run again with --apply):"))
    for line in added:
        print("  " + line)


if __name__ == "__main__":
    main()
