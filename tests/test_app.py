"""Checks on the Streamlit app's catalogue lookups (no network).  Run: python -m pytest tests"""

import json
from pathlib import Path

import pytest
import requests

pytest.importorskip("plotly")
st = pytest.importorskip("streamlit")
from streamlit.testing.v1 import AppTest

ROOT = Path(__file__).resolve().parents[1]
LINE1, LINE2 = [
    l.strip() for l in (ROOT / "data/nusat26_tle.txt").read_text(encoding="utf-8").splitlines()
    if l.startswith(("1 ", "2 "))
]
SPACETRACK_JSON = json.dumps([{"INTLDES": "2022-033AD", "LAUNCH": "2022-04-01",
                               "COUNTRY": "ARGN", "SITE": "AFETR", "CURRENT": "Y"}])
CELESTRAK_CSV = ("OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,OWNER,LAUNCH_DATE\n"
                 "NUSAT-26 (M SOMERVILLE),2022-033AD,52184,PAY,+,ARGN,2022-04-01\n")


@pytest.fixture
def urls(monkeypatch):
    """Replace all HTTP with canned replies; returns the list of requested URLs."""
    seen = []

    def fake(self, method, url, **kwargs):
        seen.append(url)
        resp = requests.Response()
        resp.status_code = 200
        body = "[]"
        if "class/satcat" in url:
            body = SPACETRACK_JSON
        elif "celestrak.org" in url:
            body = CELESTRAK_CSV
        resp._content = body.encode()
        return resp

    monkeypatch.setattr(requests.Session, "request", fake)
    st.cache_data.clear()
    return seen


def load_satellite(**secrets):
    at = AppTest.from_file(str(ROOT / "src/app.py"), default_timeout=60)
    at.secrets["APP_PASSWORD"] = ""
    for key, value in secrets.items():
        at.secrets[key] = value
    at.run()
    at.text_input(key="manual_l1").input(LINE1)
    at.text_input(key="manual_l2").input(LINE2)
    next(b for b in at.button if b.label == "Load TLE").click().run()
    assert not at.exception
    assert any("2022-033AD" in m.value for m in at.markdown)      # catalogue card is filled
    return at


def test_spacetrack_not_queried_again_on_interaction(urls):
    at = load_satellite(SPACETRACK_USER="test", SPACETRACK_PASS="test")
    at.slider(key="sk_solar_factor").set_value(1.5).run()
    at.slider(key="sk_solar_factor").set_value(2.0).run()
    assert not at.exception
    assert sum("ajaxauth/login" in u for u in urls) == 1


def test_celestrak_fallback_requests_one_satellite(urls):
    load_satellite()
    celestrak = [u for u in urls if "celestrak.org" in u]
    assert len(celestrak) == 1
    assert "CATNR=52184" in celestrak[0]


@pytest.mark.parametrize("password", ["", "test"])
def test_link_to_the_new_page_shows_with_or_without_the_password_box(password):
    at = AppTest.from_file(str(ROOT / "src/app.py"), default_timeout=60)
    at.secrets["APP_PASSWORD"] = password
    at.run()
    assert not at.exception
    assert any(t.label == "Password" for t in at.text_input) == bool(password)
    assert at.main[0].type == "info"        # the first thing on the page
    assert "https://falahi1.github.io/leo-stationkeeping/" in at.info[0].value
