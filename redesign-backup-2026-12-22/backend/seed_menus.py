"""Load the website's navigation into the Menus table, once.

    python seed_menus.py                       into the default tenant
    python seed_menus.py --tenant acme         into another tenant
    python seed_menus.py --complete            finish a run that stopped half way: add the missing originals
    python seed_menus.py --add-register        only add Register beside Login, to menus that exist
    python seed_menus.py --dropdowns           preview the Home / Location / Car navigation (writes nothing)
    python seed_menus.py --dropdowns --apply   make those changes, after saving a backup file
    python seed_menus.py --luxury              preview adding Services and the Book Now dropdown (writes nothing)
    python seed_menus.py --luxury --apply      make those changes, after saving a backup file
    python seed_menus.py --restore FILE        undo --dropdowns or --luxury, using that backup file

These are the menu items the website used to have written into its page, and Register next to
Login. A plain run does nothing when the tenant already has menus, so it never duplicates or
overwrites anything, and never brings back a menu the administrator deleted on purpose. A run that
stopped half way (a network error, say) is finished with ``--complete``: it creates only the original
menus that have no menu for their address yet. A website whose menus were all made by hand, with none
of these addresses, is left alone by both. After this, the administrator manages the menus from the admin page.
``--add-register`` is for a website whose menus were made before Register existed: it adds that one
menu, only when no menu leads to /register yet, and changes nothing else. (The same can be done by
hand on the admin page: Add menu, name Register, URL /register.)

``--dropdowns`` turns a flat navigation into the grouped one: it adds Home, puts the five places
under a new Location menu, adds four car services under Car, and draws About Us as a plain link. It
deletes nothing and leaves every other menu (and each address) as it is. A plain first run does this
too, straight after loading the original menus. It is meant to be run once: running it again adds
back whatever of those entries no longer exists.
Create the table first:  python create_resources.py --menus
"""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import config
import menu_service
from database import get_dynamodb
from models import MAX_DISPLAY_ORDER, MenuCreate, MenuUpdate

# (name, route, style) in display order. Book Now and Request a Quote are buttons.
ORIGINAL_MENUS = [
    ("About Us", "/about-us", "link"),
    ("Dehradun", "/dehradun", "link"),
    ("Chandigarh", "/chandigarh", "link"),
    ("Shimla", "/shimla", "link"),
    ("Delhi", "/delhi", "link"),
    ("Hyderabad", "/hyderabad", "link"),
    ("Car", "/car", "link"),
    ("Tour", "/tour", "link"),
    ("Book Now", "/book-now", "primary"),
    ("Request a Quote", "/request-a-quote", "accent"),
    ("Login", "/admin", "link"),
    ("Register", "/register", "link"),
]
REGISTER = ORIGINAL_MENUS[-1]

# the grouped navigation (--dropdowns)
PLACE_ROUTES = ("/dehradun", "/chandigarh", "/shimla", "/delhi", "/hyderabad")
CAR_SERVICES = [("Car Rental", "/car-rental"), ("Self Drive Cars", "/self-drive-cars"),
                ("With Driver", "/with-driver"), ("Luxury Cars", "/luxury-cars")]


def _route(url: str) -> str:
    """The comparable form of a menu address: no query string, no trailing slash, lower case."""
    return url.split("?")[0].rstrip("/").lower()


def seed(tenant_id: str, *, complete: bool = False) -> int:
    """Create the original menus for a tenant that has none. Returns how many were created.

    A tenant that already has menus is left alone, so a menu the administrator deleted on purpose does
    not come back. With ``complete`` (after a run that failed half way) the original menus that have no
    menu for their address yet are added: a menu counts as present when any menu of the tenant already
    leads to its address, so nothing is duplicated or overwritten. A tenant whose menus include none of
    the original addresses was set up by hand and is left alone either way.
    """
    existing = menu_service.list_menus(tenant_id)
    if existing and not complete:
        return 0
    present = {_route(m.menu_url) for m in existing}
    if existing and not any(_route(url) in present for _, url, _ in ORIGINAL_MENUS):
        return 0
    created = 0
    for order, (name, url, style) in enumerate(ORIGINAL_MENUS, start=1):
        if _route(url) in present:
            continue
        menu_service.create_menu(tenant_id, MenuCreate(
            menu_name=name, menu_url=url, display_order=order, status="active", style=style))
        created += 1
    return created


def add_register(tenant_id: str) -> bool:
    """Add the Register menu right after Login, unless a menu already leads to /register.

    Returns whether it was added. Nothing else is read or changed.
    """
    menus = menu_service.list_menus(tenant_id)
    if any(_route(m.menu_url) == REGISTER[1] for m in menus):
        return False
    login = next((m for m in menus if m.menu_url.rstrip("/").lower() == "/admin"), None)
    order = (login or max(menus, key=lambda m: m.display_order, default=None))
    name, url, style = REGISTER
    menu_service.create_menu(tenant_id, MenuCreate(
        menu_name=name, menu_url=url, display_order=min(order.display_order + 1, MAX_DISPLAY_ORDER) if order else 1,
        status="active", style=style))
    return True


def add_dropdowns(tenant_id: str, *, apply: bool = True, created: Optional[list] = None) -> list[str]:
    """Group a tenant's menus under Location and Car, and add Home. Returns what was changed, one line
    each; with ``apply`` false nothing is written and the lines say what would be changed.

    Every step looks at what is there first, so a run that stopped half way is finished by running it
    again. The ids of new menus are appended to ``created`` as they are made (for ``--restore``).
    """
    menus = menu_service.list_menus(tenant_id)
    if not menus:
        return []
    done: list[str] = []
    routes = {_route(m.menu_url) for m in menus}
    mains = [m for m in menus if not m.parent_menu_id]  # in display order

    def main_menu(route: str, name: str):
        return (next((m for m in mains if _route(m.menu_url) == route), None)
                or next((m for m in mains if m.menu_name.casefold() == name), None))

    def create(name: str, url: str, order: int, parent=None, style: str = "link"):
        done.append(f"add '{name}' ({url})" + (f" under '{parent.menu_name}'" if parent else ""))
        data = MenuCreate(menu_name=name, menu_url=url, display_order=order, style=style,
                          parent_menu_id=parent.menu_id if parent else None)
        if not apply:  # a stand-in, so the later steps can be worked out
            return menu_service.MenuOut(menu_id=f"new-{len(done)}", tenant_id=tenant_id, created_at="",
                                        updated_at="", **data.model_dump())
        menu = menu_service.create_menu(tenant_id, data)
        if created is not None:
            created.append(menu.menu_id)
        return menu

    def change(menu, note: str, **fields):
        done.append(f"'{menu.menu_name}': {note}")
        if apply:
            menu_service.update_menu(tenant_id, menu.menu_id, MenuUpdate(**fields))

    # Location, with the places that are still main menus
    with_children = {m.parent_menu_id for m in menus if m.parent_menu_id}
    location = main_menu("/location", "location")
    places = [m for m in mains if _route(m.menu_url) in PLACE_ROUTES and m.menu_id not in with_children
              and (location is None or m.menu_id != location.menu_id)]
    if places:
        if location is None:
            location = create("Location", "/location", places[0].display_order)
        last = max((m.display_order for m in menus if m.parent_menu_id == location.menu_id), default=0)
        for offset, place in enumerate(places, start=1):
            change(place, f"move under '{location.menu_name}'", parent_menu_id=location.menu_id,
                   display_order=min(last + offset, MAX_DISPLAY_ORDER))

    # the car services, under the Car menu
    car = main_menu("/car", "car")
    if car is not None:
        for order, (name, url) in enumerate(CAR_SERVICES, start=1):
            if url not in routes:
                create(name, url, order, parent=car)

    # Home first ("/" has the empty comparable form), drawn as the button; About Us becomes a link
    home = main_menu("", "home") or create("Home", "/", 0, style="accent")
    about = main_menu("/about-us", "about us")
    if about is not None and about.style == "accent":
        change(about, "draw as a plain link instead of an orange button", style="link")

    # number the main menus: Home, About Us, Location, then the others in the order they had
    first = [m for m in (home, about, location) if m is not None]
    taken = {m.menu_id for m in first} | {m.menu_id for m in places}
    for order, menu in enumerate(first + [m for m in mains if m.menu_id not in taken], start=1):
        if menu.display_order != order:
            done.append(f"'{menu.menu_name}': display order {order}")
            if apply:
                menu_service.update_menu(tenant_id, menu.menu_id, MenuUpdate(display_order=order))
    return done


BOOK_NOW_KINDS = [("Book a Stay", "/book-now/stay"), ("Book a Car", "/book-now/car"), ("Book a Tour", "/book-now/tour")]


def add_luxury(tenant_id: str, *, apply: bool = True, created: Optional[list] = None) -> list[str]:
    """What the luxury website design asks of the navigation: a Services menu and a Book Now dropdown
    (Book a Stay, Book a Car, Book a Tour). It only ADDS. Every existing menu keeps its address and
    name (the places and car services are owned by their listings, so their addresses are left
    alone; the website opens them on their own pages whichever address they have).

    Each step checks what is there first, so running it again adds only what is still missing.
    Returns one line per change; with ``apply`` false nothing is written.
    """
    menus = menu_service.list_menus(tenant_id)
    if not menus:
        return []
    done: list[str] = []
    routes = {_route(m.menu_url) for m in menus}
    mains = [m for m in menus if not m.parent_menu_id]

    def create(name: str, url: str, order: int, parent=None, style: str = "link"):
        done.append(f"add '{name}' ({url})" + (f" under '{parent.menu_name}'" if parent else ""))
        if not apply:
            return
        menu = menu_service.create_menu(tenant_id, MenuCreate(
            menu_name=name, menu_url=url, display_order=min(order, MAX_DISPLAY_ORDER), style=style,
            parent_menu_id=parent.menu_id if parent else None))
        if created is not None:
            created.append(menu.menu_id)

    if "/services" not in routes and "/service" not in routes:
        tour = next((m for m in mains if _route(m.menu_url) in ("/tour", "/tours")), None)
        at = (tour.display_order + 1) if tour else len(mains) + 1
        create("Services", "/services", at)
        # make room right after Tour: the main menus from there on move down one place
        for menu in mains:
            if menu.display_order >= at and menu.display_order < MAX_DISPLAY_ORDER:
                done.append(f"'{menu.menu_name}': display order {menu.display_order + 1}")
                if apply:
                    menu_service.update_menu(tenant_id, menu.menu_id, MenuUpdate(display_order=menu.display_order + 1))

    book = next((m for m in mains if _route(m.menu_url) == "/book-now"), None)
    if book is not None:
        for order, (name, url) in enumerate(BOOK_NOW_KINDS, start=1):
            if url not in routes:
                create(name, url, order, parent=book)
    return done


def _stored_menus(tenant_id: str) -> list[dict]:
    """The tenant's menu items as stored, with DynamoDB's Decimal numbers as whole numbers."""
    return [{k: int(v) if k == "display_order" else v for k, v in item.items()}
            for item in menu_service._items(tenant_id)]


def apply_dropdowns(tenant_id: str, folder: Path, change=None) -> tuple[list[str], Optional[Path]]:
    """``add_dropdowns`` (or another change function such as ``add_luxury``) with a backup: the menus as
    they were are written to a file in ``folder`` first, and the ids of the new menus are added to it,
    even if a step fails."""
    change = change or add_dropdowns
    if not change(tenant_id, apply=False):
        return [], None
    backup = {"tenant_id": tenant_id, "items": _stored_menus(tenant_id), "created": []}
    path = folder / f"menus-backup-{datetime.now(timezone.utc):%Y%m%d-%H%M%S-%f}.json"
    path.write_text(json.dumps(backup, indent=2), encoding="utf-8")
    try:
        return change(tenant_id, created=backup["created"]), path
    finally:
        path.write_text(json.dumps(backup, indent=2), encoding="utf-8")


def restore(path: Path) -> tuple[int, int]:
    """Put every menu of a backup file back as it was, then delete the menus that run had added.
    Edits made to the backed-up menus since then are undone; menus added by hand are kept.
    Returns (menus put back, menus deleted)."""
    backup = json.loads(Path(path).read_text(encoding="utf-8"))
    tenant_id = backup["tenant_id"]
    table = get_dynamodb().Table(config.MENUS_TABLE)
    for item in backup["items"]:
        table.put_item(Item=item)
    deleted = 0
    for menu_id in reversed(backup["created"]):  # children were made after their parent
        try:
            menu_service.delete_menu(tenant_id, menu_id)
            deleted += 1
        except menu_service.MenuNotFoundError:
            pass  # already deleted by hand
    return len(backup["items"]), deleted


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed the website's original menus.")
    parser.add_argument("--tenant", default=config.DEFAULT_TENANT_ID)
    parser.add_argument("--complete", action="store_true",
                        help="add the original menus that are missing (after a run that stopped half way)")
    parser.add_argument("--add-register", action="store_true",
                        help="only add the Register menu to menus that already exist")
    parser.add_argument("--dropdowns", action="store_true",
                        help="preview the grouped Home / Location / Car navigation (add --apply to make it)")
    parser.add_argument("--luxury", action="store_true",
                        help="preview adding Services and the Book Now dropdown (add --apply to make them)")
    parser.add_argument("--apply", action="store_true", help="with --dropdowns or --luxury: write the changes")
    parser.add_argument("--restore", metavar="FILE", help="undo --dropdowns or --luxury using its backup file")
    args = parser.parse_args()
    if args.restore:
        put_back, deleted = restore(Path(args.restore))
        print(f"Put {put_back} menus back as they were and deleted {deleted} added ones.")
        raise SystemExit(0)
    if args.dropdowns or args.luxury:
        change = add_luxury if args.luxury else add_dropdowns
        if args.apply:
            changes, backup_file = apply_dropdowns(args.tenant, Path(__file__).resolve().parent, change)
        else:
            changes, backup_file = change(args.tenant, apply=False), None
        for line in changes:
            print(f"  {line}")
        if not changes:
            print(f"Nothing to change for tenant '{args.tenant}' in table '{config.MENUS_TABLE}'.")
        elif args.apply:
            print(f"Made {len(changes)} changes. Backup: {backup_file}")
        else:
            print(f"Preview only, nothing written: {len(changes)} changes. Add --apply to make them.")
        raise SystemExit(0)
    if args.add_register:
        if add_register(args.tenant):
            print(f"Added the Register menu for tenant '{args.tenant}' in table '{config.MENUS_TABLE}'.")
        else:
            print(f"Tenant '{args.tenant}' already has a menu for /register; nothing changed.")
        raise SystemExit(0)
    created = seed(args.tenant, complete=args.complete)
    if created and not args.complete:
        add_dropdowns(args.tenant)
    if created:
        print(f"Created {created} menus for tenant '{args.tenant}' in table '{config.MENUS_TABLE}'.")
    else:
        print(f"Tenant '{args.tenant}' already has menus in '{config.MENUS_TABLE}'; nothing changed "
              f"(use --complete to add any original menus that are missing).")
