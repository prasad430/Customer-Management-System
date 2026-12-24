"""Create or change the administrator account used to manage website menus.

    python set_admin.py                      asks for a username and password
    python set_admin.py --username owner     asks only for the password
    python set_admin.py --rotate-secret      signs everybody out (new token-signing secret), keeps the
                                             password. A new password does this too
    python set_admin.py --revoke             removes the administrator sign-in completely
                                             (nobody can sign in until it is set up again)

Writes ADMIN_USERNAME, ADMIN_PASSWORD_HASH and AUTH_SECRET into backend/.env. The
password itself is never stored or printed, and other lines of .env are left alone.
Restart the backend afterwards.
"""
import argparse
import getpass
import os
import re
import secrets
import shutil
import stat
import sys
import tempfile
from pathlib import Path

import auth
from models import password_problem  # one set of password rules for every way of setting a password

ENV_FILE = Path(__file__).resolve().parent / ".env"
MIN_PASSWORD_LENGTH = auth.MIN_PASSWORD_LENGTH
_BOM = b"\xef\xbb\xbf"
# NAME=value, optionally written as "export NAME=value"; a "# NAME=value" comment never matches
_ASSIGNMENT = re.compile(r"\s*(export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=")


def _name_of(line: str) -> str:
    found = _ASSIGNMENT.match(line)
    return found.group(2) if found else ""


def read_lines() -> list[str]:
    """The lines of .env. Split on line endings only: ``str.splitlines`` also splits on a few control
    characters (U+2028, form feed...) that could sit inside a value, and would corrupt it on rewrite."""
    if not ENV_FILE.exists():
        return []
    lines = ENV_FILE.read_bytes().decode("utf-8-sig").replace("\r\n", "\n").split("\n")
    return lines[:-1] if lines and lines[-1] == "" else lines


def write_lines(lines: list[str]) -> None:
    """Replace .env in one step: a crash or full disk leaves the old file whole, never half-written.

    The new content goes to a temporary file in the same folder, which then takes the place of .env.
    The file's permissions, encoding (UTF-8, with or without BOM) and line endings are kept.
    """
    target = Path(os.path.realpath(ENV_FILE))  # a .env that is a link is changed where it points
    old = target.read_bytes() if target.exists() else b""
    newline = "\r\n" if b"\r\n" in old else "\n"
    data = (_BOM if old.startswith(_BOM) else b"") + (newline.join(lines) + newline).encode("utf-8")
    fd, temp_name = tempfile.mkstemp(dir=target.parent, prefix=target.name + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        if target.exists():
            shutil.copymode(target, temp_name)  # otherwise the file keeps the private mode mkstemp gave it
        os.replace(temp_name, target)  # atomic on Windows and POSIX alike
    except BaseException:
        try:
            os.chmod(temp_name, stat.S_IWRITE | stat.S_IREAD)  # a copy of a read-only .env could not be removed
            os.unlink(temp_name)
        except OSError:
            pass
        raise


def current_value(lines: list[str], name: str) -> str:
    for line in lines:
        if _name_of(line) == name:
            return line.partition("=")[2].strip().strip("'\"")
    return ""


def put(lines: list[str], name: str, value: str) -> list[str]:
    """Set ``name`` to ``value`` (single-quoted, so '$' is kept as it is).

    A line written as ``export NAME=...`` is replaced in place and keeps its ``export``. A name that
    appears more than once ends up once: the last one is the one a program would have used.
    """
    result: list[str] = []
    done = False
    for line in lines:
        if _name_of(line) != name:
            result.append(line)
        elif not done:
            export = "export " if _ASSIGNMENT.match(line).group(1) else ""
            result.append(f"{export}{name}='{value}'")
            done = True
    return result if done else result + [f"{name}='{value}'"]


def ask_password(username: str) -> str:
    while True:
        password = getpass.getpass("New admin password: ")
        if problem := password_problem(password, username):
            print(f"  {problem}")
        elif password != getpass.getpass("Repeat the password: "):
            print("  The two passwords differ.")
        else:
            return password


def main() -> None:
    parser = argparse.ArgumentParser(description="Set the menu administrator's sign-in.")
    parser.add_argument("--username")
    parser.add_argument("--password-stdin", action="store_true",
                        help="read the password from standard input (for scripts)")
    parser.add_argument("--rotate-secret", action="store_true")
    parser.add_argument("--revoke", action="store_true", help="remove the administrator sign-in")
    args = parser.parse_args()

    lines = read_lines()
    if args.revoke:
        kept = [line for line in lines if _name_of(line)
                not in ("ADMIN_USERNAME", "ADMIN_PASSWORD_HASH", "AUTH_SECRET")]
        write_lines(kept)
        print("Removed the administrator sign-in from .env. Restart the backend; run set_admin.py to set it up again.")
        return
    if args.rotate_secret:  # sign everybody out without touching the password
        if not current_value(lines, "ADMIN_USERNAME"):
            sys.exit("No administrator is set up yet. Run set_admin.py without options first.")
        write_lines(put(lines, "AUTH_SECRET", secrets.token_urlsafe(48)))
        print("Replaced the token-signing secret. Everybody is signed out once the backend restarts.")
        return
    username = (args.username or input("Admin username [admin]: ").strip() or "admin")
    if not username.isprintable() or "'" in username or "\\" in username or len(username) > 100:
        sys.exit("The username may not contain quotes, backslashes or control characters.")

    if args.password_stdin:
        password = sys.stdin.readline().rstrip("\r\n")
        if problem := password_problem(password, username):
            sys.exit(problem)
    else:
        password = ask_password(username)

    lines = put(lines, "ADMIN_USERNAME", username)
    lines = put(lines, "ADMIN_PASSWORD_HASH", auth.hash_password(password))
    # A new password always comes with a new signing secret, so a session opened with the old
    # password (for example by someone who learned it) cannot outlive the change.
    lines = put(lines, "AUTH_SECRET", secrets.token_urlsafe(48))

    write_lines(lines)
    print(f"Saved the admin sign-in for '{username}' in {ENV_FILE.name}. Restart the backend.")


if __name__ == "__main__":
    main()
