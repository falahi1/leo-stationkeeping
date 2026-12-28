"""Login and requests to Space-Track.  Errors never carry the login."""

import time
from datetime import date

import requests

LOGIN = "https://www.space-track.org/ajaxauth/login"
QUERY = "https://www.space-track.org/basicspacedata/query/class"

GAP_S = 2.1                  # between requests: keeps under 30 a minute
IDS_PER_REQUEST = 300        # current orbits and catalogue entries
IDS_PER_HISTORY = 10         # satellites per history request, one calendar year each
TIMEOUT_S = 120


class SpaceTrackError(Exception):
    """Space-Track could not be reached, refused the login or sent no records."""


class Client:
    def __init__(self, user, password, session=None, clock=time.monotonic, sleep=time.sleep):
        self._login = {"identity": user, "password": password}
        self._session = session or requests.Session()
        self._session.headers["User-Agent"] = "orbitkeeper"
        self._clock, self._sleep = clock, sleep
        self._last_s = None
        self._logged_in = False

    def latest(self, ids) -> list[dict]:
        """Current orbit of each satellite.  Satellites with no public orbit are absent."""
        records = []
        for group in _groups(ids, IDS_PER_REQUEST):
            found = self._query(f"gp/NORAD_CAT_ID/{group}")
            if not found:       # a history may be empty, a whole group of current orbits not
                raise SpaceTrackError("Space-Track sent no orbits for a group of satellites")
            records += found
        return records

    def history(self, ids, start: date, end: date) -> list[dict]:
        """Every published orbit from start to end."""
        records = []
        for group in _groups(ids, IDS_PER_HISTORY):
            for year in range(start.year, end.year + 1):
                first, last = max(start, date(year, 1, 1)), min(end, date(year + 1, 1, 1))
                if first < last:
                    records += self._query(f"gp_history/NORAD_CAT_ID/{group}"
                                           f"/EPOCH/{first}--{last}/orderby/EPOCH%20asc")
        return records

    def catalogue(self, ids) -> list[dict]:
        """Satellite catalogue entries (owner, launch date and so on)."""
        return [r for group in _groups(ids, IDS_PER_REQUEST)
                for r in self._query(f"satcat/NORAD_CAT_ID/{group}/CURRENT/Y")]

    def _query(self, path: str) -> list[dict]:
        if not self._logged_in:
            reply = self._send(self._session.post, LOGIN, data=self._login)
            if "Failed" in reply.text:
                raise SpaceTrackError("Space-Track refused the login")
            self._logged_in = True
        reply = self._send(self._session.get, f"{QUERY}/{path}/FORMAT/json")
        try:
            records = reply.json()
        except ValueError:
            records = None
        if not isinstance(records, list):   # errors arrive as a JSON object or a web page
            raise SpaceTrackError("Space-Track sent an error instead of a list of records")
        return records

    def _send(self, method, url, **kwargs):
        if self._last_s is not None:
            self._sleep(max(0.0, self._last_s + GAP_S - self._clock()))
        self._last_s = self._clock()
        failure = None
        try:
            reply = method(url, timeout=TIMEOUT_S, **kwargs)
        except requests.RequestException as error:
            failure = type(error).__name__
        # Raised outside the except block: the requests error holds the request, login and all.
        if failure:
            raise SpaceTrackError(f"Space-Track request failed ({failure})")
        if reply.status_code != 200:
            raise SpaceTrackError(f"Space-Track answered with status {reply.status_code}")
        return reply


def _groups(ids, size):
    """Comma-separated id lists, at most size ids in each."""
    ids = list(ids)
    return [",".join(map(str, ids[i:i + size])) for i in range(0, len(ids), size)]
