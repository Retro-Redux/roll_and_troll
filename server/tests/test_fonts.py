"""Every font the game shows ships with the game. Nothing may be taken from the device, so all devices look alike."""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[2] / "web"
SOURCES = [*WEB.glob("*.css"), *WEB.glob("*.js"), *WEB.glob("*.html")]
# Fonts that live on some devices and not others, and the generic names that let the device choose.
DEVICE = r"Arial|Helvetica|Georgia|Times|Trebuchet|Verdana|Tahoma|Segoe|Roboto|Courier|Cooper Black|Bookman|Rockwell|Impact|Comic Sans" \
         r"|system-ui|ui-rounded|ui-sans-serif|ui-serif|monospace|cursive|fantasy|(?<!sans-)\bserif\b"


def faces():
    css = (WEB / "styles.css").read_text()
    return dict(re.findall(r'@font-face\s*{\s*font-family:\s*"([^"]+)";\s*src:\s*url\("([^"]+)"\)', css))


def test_no_device_fonts_are_named():
    for path in SOURCES:
        for number, line in enumerate(path.read_text().splitlines(), 1):
            found = re.search(DEVICE, line)
            assert not found, f"{path.name}:{number} names a device font: {found.group(0)}"


def test_every_font_file_is_in_the_game_and_waits_instead_of_swapping():
    css = (WEB / "styles.css").read_text()
    assert len(faces()) >= 10
    for family, file in faces().items():
        assert (WEB / file).is_file(), f"{family}: {file} is missing"
    # While a font is still arriving the text stays blank for a moment, rather than showing in a device font.
    assert css.count("@font-face") == css.count("font-display: block")


def test_the_last_resort_only_follows_a_shipped_font():
    # "sans-serif" is what shows if a font file fails to load. It may only end the two stacks and the dice numerals.
    allowed = ('--display: "Troll Display", sans-serif;', '--body: "Troll Text", sans-serif;', '"Troll Display", sans-serif')
    for path in SOURCES:
        for number, line in enumerate(path.read_text().splitlines(), 1):
            if "sans-serif" in line:
                assert any(stack in line for stack in allowed), f"{path.name}:{number} uses sans-serif on its own"


def test_every_named_family_is_shipped():
    shipped = set(faces())
    for path in SOURCES:
        text = path.read_text()
        for value in re.findall(r"font(?:-family)?:\s*([^;}]+)", text):
            for family in re.findall(r'"([^"]+)"', value):
                assert family in shipped or family.startswith("${"), f"{path.name}: {family} is not shipped"
    # The title screen's alternate looks.
    app = (WEB / "app.js").read_text()
    looks = re.search(r"const TITLE_FONTS = \[(.*?)\]", app, re.S).group(1)
    for family in re.findall(r'"([^",]+)"', looks):
        assert family in shipped, f"title look {family} is not shipped"
    assert {"Troll Display", "Troll Text", "Shrikhand"} <= shipped


def test_only_signs_the_text_font_has_are_written():
    # Any other sign would come from the device. Draw it instead, or check that Nunito has it and add it here.
    for path in SOURCES:
        text = re.sub(r"/\*.*?\*/|(?<!:)//[^\n]*", "", path.read_text(), flags=re.S)
        strange = {sign for sign in text if ord(sign) > 126} - set("·»×’•…−")
        assert not strange, f"{path.name} writes {strange}"
