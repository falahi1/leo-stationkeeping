import sys

import pytest


@pytest.fixture(autouse=True)
def keep_main_module():
    """Streamlit's test runner leaves the app as __main__, and worker processes would then run it."""
    main = sys.modules["__main__"]
    yield
    sys.modules["__main__"] = main
