"""Run the real API against an in-memory AWS, for browser tests. Nothing leaves this machine.

    python tests/e2e_server.py --port 9300 --origin http://localhost:5199

Two sample customers exist at start, so tests can check they are left alone. The website's
menus (with the Location and Car dropdowns) are loaded too. The administrator is user "test-admin"; its password is new
on every start and printed below, or taken from E2E_ADMIN_PASSWORD when the test runner sets it.
"""
import argparse

import os

import conftest  # fake credentials, and backend/.env is not read
import uvicorn
from moto import mock_aws

parser = argparse.ArgumentParser()
parser.add_argument("--port", type=int, default=9300)
parser.add_argument("--origin", default="http://localhost:5199")
args = parser.parse_args()

with mock_aws():
    import auth
    import config
    import create_resources
    import customer_service
    import email_service
    import main
    import ratelimit
    import reset_api
    import reset_service
    import seed_content
    import seed_listings
    import seed_menus

    config.FRONTEND_ORIGINS[:] = [args.origin]  # the CORS middleware holds this same list
    auth._ITERATIONS = 1000  # quick password hashing for the browser tests; the hash records its count
    # Browser tests register many visitors from one address; the real limit (10 per 10 minutes) is
    # tested in backend/tests/test_register.py.
    main._register_limit = ratelimit.RateLimit(limit=10_000, seconds=600)

    # Forgot Password: the mock Amazon SES trusts the sender, and the code the browser tests need is read
    # from the mock mailbox below. The one-minute wait before another code is 3 seconds here, and the
    # other limits are off (they are tested in backend/tests/test_password_reset.py).
    conftest.trust_sender()
    mailbox = conftest.Mailbox()
    reset_service.RESEND_AFTER_SECONDS = 3
    reset_api._request_cooldown = ratelimit.RateLimit(limit=1, seconds=3)
    for name in ("_request_ip", "_request_hourly", "_verify_ip", "_verify_email", "_confirm_ip"):
        setattr(reset_api, name, ratelimit.RateLimit(limit=100_000, seconds=600))

    # Amazon SES refuses a message for the addresses a test lists here (as the real one does for an address
    # that is not verified while the account is in its sandbox). Only those addresses: the server is shared
    # by tests that run side by side, so nothing global is switched. The refusal is raised from the SES
    # client itself, so the app's own email code, clean-up and error answer are what the test exercises.
    import database
    from botocore.exceptions import ClientError

    refused: set[str] = set()

    class RefusingSes:
        def __init__(self, real):
            self._real = real

        def send_email(self, **kwargs):
            if refused.intersection(kwargs["Destination"]["ToAddresses"]):
                raise ClientError({"Error": {"Code": "MessageRejected", "Message": "Email address is not verified."}}, "SendEmail")
            return self._real.send_email(**kwargs)

    email_service.get_ses = lambda: RefusingSes(database.get_ses())

    @main.app.post("/__test__/ses-refuses", include_in_schema=False)
    def ses_refuses(to: str, refuse: bool = True) -> dict:
        """Test harness only: make mock SES refuse (or accept again) the emails to one address."""
        (refused.add if refuse else refused.discard)(to)
        return {"refused": sorted(refused)}

    @main.app.get("/__test__/mailbox", include_in_schema=False)
    def read_mailbox(to: str) -> dict:
        """Test harness only (this file never runs in the real app): the code in the newest email to an address."""
        try:
            return {"code": mailbox.code_for(to), "count": len(mailbox.to(to))}
        except AssertionError:
            return {"code": None, "count": len(mailbox.to(to))}

    create_resources.create_table()
    create_resources.create_menus_table()
    create_resources.create_inquiries_table()
    create_resources.create_auth_tables()
    create_resources.create_content_table()
    create_resources.create_bucket()
    seed_menus.seed(config.DEFAULT_TENANT_ID)
    seed_menus.add_dropdowns(config.DEFAULT_TENANT_ID)  # as a first run of seed_menus.py does
    seed_content.seed(config.DEFAULT_TENANT_ID)  # the current page text, as seed_content.py --apply does
    seed_listings.seed(config.DEFAULT_TENANT_ID)  # the listings, as seed_listings.py --apply does
    customer_service.create_customer("Existing One", "one@example.com", "9000000001")
    customer_service.create_customer("Existing Two", "two@example.com", "9000000002")

    if not os.environ.get("E2E_ADMIN_PASSWORD"):
        print(f"Demo administrator -> user: {conftest.ADMIN_USER}   password: {conftest.ADMIN_PASSWORD}", flush=True)

    # moto (the mock AWS) is not thread-safe: a transaction copies a table while another request writes
    # to it, which fails with "dictionary changed size during iteration" under the browser tests'
    # parallel workers. Real DynamoDB has no such limit, so only this mock server makes its AWS calls
    # take turns (hashing, uploads and everything else in the requests still run side by side).
    import threading

    from moto.core.botocore_stubber import BotocoreStubber

    _real_call, _aws_turn = BotocoreStubber.__call__, threading.RLock()

    def _one_aws_call_at_a_time(self, *call_args, **call_kwargs):
        with _aws_turn:
            return _real_call(self, *call_args, **call_kwargs)

    BotocoreStubber.__call__ = _one_aws_call_at_a_time

    uvicorn.run(main.app, host="127.0.0.1", port=args.port, log_level="warning")
