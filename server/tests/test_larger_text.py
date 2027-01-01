"""The larger text setting may not touch a screen while it is off: every rule in its file waits for the setting's class."""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[2] / "web"


def test_every_rule_waits_for_the_setting():
    css = re.sub(r"/\*.*?\*/", "", (WEB / "larger-text.css").read_text(), flags=re.S)
    assert css.count("{") == css.count("}")
    css = re.sub(r"@media[^{]*\{", "", css)
    selectors = [part.strip(" \n}") for part in re.findall(r"([^{}]+)\{", css)]
    assert len(selectors) > 40
    for group in selectors:
        # Commas inside :is(...) do not start a new selector.
        for selector in re.split(r",(?![^(]*\))", group):
            assert re.match(r"(html)?\.larger-text\b", selector.strip()), selector
