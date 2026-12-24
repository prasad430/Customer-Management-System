"""Regression test for audit issue 1: the browser test must never delete other people's data."""
import re
import sys
from types import SimpleNamespace

from conftest import BACKEND

sys.path.insert(0, str(BACKEND.parent))
import webapp_test  # noqa: E402


AUTH = {"Authorization": "Bearer not-a-real-token"}


class FakeRequest:
    def __init__(self, status=204):
        self.calls, self.headers, self.status = [], [], status

    def delete(self, url, headers=None):
        self.calls.append(("DELETE", url))
        self.headers.append(headers)
        return SimpleNamespace(status=self.status)

    def get(self, url):
        raise AssertionError(f"cleanup must not list customers: {url}")


def test_cleanup_deletes_only_the_ids_this_run_created():
    request = FakeRequest()
    assert webapp_test.remove_created(request, "http://api", ["mine-1", "mine-2"], AUTH) == []
    assert request.calls == [("DELETE", "http://api/customers/mine-1"),
                             ("DELETE", "http://api/customers/mine-2")]
    assert request.headers == [AUTH, AUTH]  # the customers are for administrators: every delete carries the sign-in


def test_cleanup_with_nothing_created_deletes_nothing():
    request = FakeRequest()
    webapp_test.remove_created(request, "http://api", [], AUTH)
    assert request.calls == []


def test_cleanup_reports_records_it_could_not_remove():
    assert webapp_test.remove_created(FakeRequest(status=502), "http://api", ["mine"], AUTH) == ["mine"]


def test_script_never_deletes_from_a_listing():
    source = (BACKEND.parent / "webapp_test.py").read_text(encoding="utf-8")
    assert "api_delete_all" not in source
    assert not re.search(r"customers\?limit", source)
    assert source.count(".delete(") == 1  # only inside remove_created
