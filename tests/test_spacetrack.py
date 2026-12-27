"""Space-Track client checks, all against a fake session.  Never the real service."""

import json
import sys
import traceback
from datetime import date
from pathlib import Path

import pytest
import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from orbitkeeper.spacetrack import Client, SpaceTrackError

USER, PASSWORD = "someone@example.test", "not-a-real-password"


class Reply:
    def __init__(self, text="[]", status_code=200):
        self.text, self.status_code = text, status_code

    def json(self):
        return json.loads(self.text)


class Session:
    """Records every request and when it was made; the clock only moves when slept on."""

    def __init__(self, login=Reply('""'), query=Reply()):
        self.headers, self.login, self.query = {}, login, query
        self.urls, self.times, self.now = [], [], 0.0

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds

    def post(self, url, data, timeout):
        return self._send(url, self.login)

    def get(self, url, timeout):
        return self._send(url, self.query)

    def _send(self, url, reply):
        self.urls.append(url)
        self.times.append(self.now)
        if isinstance(reply, Exception):
            raise reply
        return reply


def client(session):
    return Client(USER, PASSWORD, session=session, clock=session.clock, sleep=session.sleep)


def assert_paced(session):
    assert all(b - a >= 2 for a, b in zip(session.times, session.times[1:]))


def test_latest_groups_ids_and_paces_requests():
    session = Session(query=Reply('[{"NORAD_CAT_ID": "1"}]'))
    ids = list(range(100000, 100839))
    records = client(session).latest(ids)
    queries = session.urls[1:]                  # the first request is the login
    assert len(queries) <= 3 and len(records) == len(queries)
    assert all("/class/gp/NORAD_CAT_ID/" in u and u.endswith("/FORMAT/json") for u in queries)
    asked = [int(i) for u in queries for i in u.split("NORAD_CAT_ID/")[1].split("/")[0].split(",")]
    assert asked == ids
    assert_paced(session)


def test_history_asks_ten_satellites_and_one_year_at_a_time():
    session = Session()
    client(session).history(list(range(1, 13)), date(2024, 6, 27), date(2026, 12, 28))
    queries = session.urls[1:]
    assert len(queries) == 6                    # 2 groups of satellites x 3 years
    assert all("/class/gp_history/NORAD_CAT_ID/" in u for u in queries)
    spans = [u.split("EPOCH/")[1].split("/")[0] for u in queries[:3]]
    assert spans == ["2024-06-27--2025-01-01", "2025-01-01--2026-01-01", "2026-01-01--2026-12-28"]
    assert_paced(session)


def test_catalogue_uses_satcat_and_logs_in_once():
    session = Session()
    c = client(session)
    c.catalogue([25544])
    c.catalogue([25544])
    assert len(session.urls) == 3
    assert "/class/satcat/NORAD_CAT_ID/25544/" in session.urls[1]
    assert session.headers["User-Agent"] == "orbitkeeper"


def assert_clean(error):
    """Neither login value may appear anywhere in the error, its causes included."""
    shown = "".join(traceback.format_exception(error))
    assert USER not in shown and PASSWORD not in shown
    assert error.__cause__ is None and error.__context__ is None


@pytest.mark.parametrize("login", [
    Reply('{"Login":"Failed"}'),
    Reply("denied", status_code=401),
    requests.ConnectionError(f"could not send {USER} {PASSWORD}"),
])
def test_failed_login_raises_without_the_credentials(login):
    session = Session(login=login)
    with pytest.raises(SpaceTrackError) as info:
        client(session).latest([25544])
    assert_clean(info.value)
    assert len(session.urls) == 1               # nothing is asked after a failed login


@pytest.mark.parametrize("query", [
    Reply(json.dumps({"error": f"no access for {USER}"})),
    Reply("<html>maintenance</html>"),
    Reply("[]", status_code=500),
    requests.Timeout(PASSWORD),
])
def test_bad_answer_raises(query):
    with pytest.raises(SpaceTrackError) as info:
        client(Session(query=query)).latest([25544])
    assert_clean(info.value)
