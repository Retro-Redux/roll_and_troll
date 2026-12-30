"""Draws the game's original racer and chip artwork as SVG files.

Run from the repository root:  python3 tools/make_art.py
Each racer is a simple character with the same googly eyes, so the cast reads
as one family. Replace any file in web/assets/racers with your own
art (same file name) and the game picks it up.
"""
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "web/assets"
INK = "#1b1b2f"
S = f'stroke="{INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"'


def eyes(x, y, gap=34, r=13, look=(3, 2)):
    out = ""
    for cx in (x - gap / 2, x + gap / 2):
        out += f'<circle cx="{cx}" cy="{y}" r="{r}" fill="#fff" stroke="{INK}" stroke-width="4"/>'
        out += f'<circle cx="{cx + look[0]}" cy="{y + look[1]}" r="{r * .45}" fill="{INK}"/>'
    return out


def smile(x, y, w=22):
    return f'<path d="M{x - w / 2} {y} q{w / 2} {w * .6} {w} 0" fill="none" {S}/>'


# id: (background, drawing)
RACERS = {
    "alchemist": ("#ffd166", f'<path d="M70 150 l25 -70 h50 l25 70 z" fill="#8d99ae" {S}/><circle cx="120" cy="150" r="46" fill="#adb5bd" {S}/><path d="M150 60 l34 -18 M168 76 l30 4" {S}/><rect x="104" y="44" width="32" height="30" rx="6" fill="#ef476f" {S}/>' + eyes(120, 140) + smile(120, 166)),
    "baba_yaga": ("#b7e4c7", f'<path d="M120 40 l18 30 30 -10 -6 32 30 14 -26 20 14 30 -32 -2 -8 32 -20 -26 -20 26 -8 -32 -32 2 14 -30 -26 -20 30 -14 -6 -32 30 10z" fill="#2d6a4f" {S}/>' + eyes(120, 116) + smile(120, 142)),
    "banana": ("#a2d2ff", f'<ellipse cx="120" cy="150" rx="86" ry="40" fill="#4895ef" {S}/><path d="M60 140 q20 -14 40 0 M140 166 q20 -12 40 0" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><circle cx="56" cy="92" r="9" fill="#4895ef" {S}/><circle cx="184" cy="84" r="7" fill="#4895ef" {S}/>' + eyes(120, 138) + smile(120, 160)),
    "blimp": ("#caf0f8", f'<path d="M120 34 l62 70 -62 86 -62 -86z" fill="#f72585" {S}/><path d="M58 104 h124 M120 34 v156" {S}/><path d="M120 190 q-24 16 0 30 q20 10 4 16" fill="none" {S}/>' + eyes(120, 96) + smile(120, 122)),
    "centaur": ("#e9c46a", f'<path d="M62 96 q-44 -8 -30 34 q8 18 26 4" fill="#fefae0" {S}/><path d="M178 96 q44 -8 30 34 q-8 18 -26 4" fill="#fefae0" {S}/><ellipse cx="120" cy="130" rx="62" ry="68" fill="#f4f1de" {S}/><ellipse cx="120" cy="170" rx="30" ry="20" fill="#e07a5f" {S}/>' + eyes(120, 116) + f'<path d="M110 168 v8 M130 168 v8" {S}/>'),
    "cheerleader": ("#ffadad", f'<ellipse cx="120" cy="134" rx="66" ry="56" fill="#e63946" {S}/><ellipse cx="120" cy="92" rx="66" ry="22" fill="#fff1e6" {S}/><path d="M60 104 l24 70 M108 112 l12 72 M180 104 l-24 70" fill="none" stroke="#fff" stroke-width="4"/><path d="M40 50 l44 34 M200 50 l-44 34" {S}/><circle cx="40" cy="50" r="10" fill="#ffd166" {S}/><circle cx="200" cy="50" r="10" fill="#ffd166" {S}/>' + eyes(120, 142) + smile(120, 164)),
    "coach": ("#3d405b", f'<circle cx="120" cy="126" r="84" fill="#ffd166" opacity=".35"/><path d="M92 58 h56 v16 h-56z" fill="#6c757d" {S}/><rect x="74" y="74" width="92" height="108" rx="22" fill="#ffe66d" {S}/><path d="M86 182 h68 v16 h-68z" fill="#6c757d" {S}/><path d="M104 58 q16 -30 32 0" fill="none" {S}/>' + eyes(120, 120) + smile(120, 146)),
    "copycat": ("#cdb4db", f'<rect x="110" y="170" width="20" height="40" fill="#b08968" {S}/><ellipse cx="120" cy="110" rx="62" ry="74" fill="#b08968" {S}/><ellipse cx="120" cy="110" rx="46" ry="58" fill="#e0fbfc" {S}/><path d="M92 76 l22 -18 M100 96 l14 -12" stroke="#fff" stroke-width="6" stroke-linecap="round"/>' + eyes(120, 112) + smile(120, 138)),
    "dicemonger": ("#95d5b2", f'<rect x="62" y="92" width="116" height="92" rx="16" fill="#1d3557" {S}/><path d="M62 92 q58 -70 116 0z" fill="#457b9d" {S}/><rect x="96" y="40" width="48" height="26" rx="8" fill="#ffd166" {S}/><path d="M150 176 l34 26" {S}/>' + eyes(120, 128) + smile(120, 154)),
    "duelist": ("#ffb703", f'<path d="M66 196 v-76 q0 -24 22 -24 h6 v-22 q0 -16 16 -16 q16 0 16 16 v6 q16 -10 26 6 q18 -6 22 14 v96z" fill="#e76f51" {S}/><path d="M110 96 v22 M136 86 v30 M162 92 v26" {S}/>' + eyes(118, 150) + smile(118, 176)),
    "egg": ("#bde0fe", f'<path d="M56 100 h128 v96 h-128z" fill="#9d4edd" {S}/><path d="M44 72 h152 v30 h-152z" fill="#c77dff" {S}/><path d="M120 72 v124" stroke="#ffd166" stroke-width="16"/><path d="M120 72 q-40 -44 -44 -10 q0 14 44 10 q40 -44 44 -10 q0 14 -44 10" fill="#ffd166" {S}/><text x="120" y="62" font-size="1"/>' + eyes(120, 140) + smile(120, 166)),
    "flip_flop": ("#fec89a", f'<path d="M50 96 h100 v-22 l44 36 -44 36 v-22 h-100z" fill="#00b4d8" {S}/><path d="M190 152 h-100 v-22 l-44 36 44 36 v-22 h100z" fill="#ff5d8f" {S}/>' + eyes(112, 110, r=11) + eyes(128, 166, r=11, look=(-3, 2))),
    "genius": ("#22223b", f'<circle cx="120" cy="112" r="70" fill="#7b2cbf" {S}/><circle cx="96" cy="86" r="16" fill="#e0aaff" opacity=".7"/><path d="M68 178 h104 l14 30 h-132z" fill="#ffd166" {S}/><path d="M40 44 l6 12 12 6 -12 6 -6 12 -6 -12 -12 -6 12 -6z M200 40 l4 9 9 4 -9 4 -4 9 -4 -9 -9 -4 9 -4z" fill="#ffd166"/>' + eyes(120, 116) + smile(120, 142)),
    "gunk": ("#f4a261", f'<path d="M70 96 h100 v84 q0 20 -20 20 h-60 q-20 0 -20 -20z" fill="#ffe8a3" {S}/><path d="M70 96 h100 v20 q-10 34 -22 0 q-12 60 -26 0 q-10 30 -22 0 q-14 44 -30 0z" fill="#9a3412" {S}/><rect x="62" y="66" width="116" height="30" rx="8" fill="#6f4518" {S}/>' + eyes(120, 158) + smile(120, 180)),
    "hare": ("#90e0ef", f'<path d="M64 96 l20 -52 22 34 14 -44 14 44 22 -34 20 52z" fill="#ffd166" {S}/><rect x="60" y="92" width="120" height="100" rx="34" fill="#f15bb5" {S}/><path d="M82 136 h76 v22 h-76z" fill="{INK}" {S}/><path d="M92 142 l10 10 M132 142 l10 10" stroke="#fff" stroke-width="4" stroke-linecap="round"/>' + smile(120, 170, 30)),
    "heckler": ("#d8f3dc", f'<path d="M58 110 l-36 -40 54 10z M182 110 l36 -40 -54 10z" fill="#52b788" {S}/><ellipse cx="120" cy="132" rx="66" ry="62" fill="#74c69d" {S}/><path d="M86 156 q34 34 68 0z" fill="{INK}" {S}/><path d="M100 158 l8 10 8 -10 8 10 8 -10 8 10" fill="#fff"/>' + eyes(120, 116, gap=44, r=15)),
    "huge_baby": ("#ccd5ae", f'<path d="M36 196 q-10 -60 30 -84 q10 -56 60 -56 q52 4 56 60 q36 24 24 80z" fill="#8d99ae" {S}/><path d="M70 96 l20 -14 M160 150 l22 6 M64 160 l-14 12" stroke="#5c677d" stroke-width="6" stroke-linecap="round"/>' + eyes(120, 132, gap=40, r=14, look=(0, 4)) + f'<path d="M104 164 h32" {S}/>'),
    "hypnotist": ("#e0e1dd", f'<path d="M56 60 h44 v70 q0 20 20 20 q20 0 20 -20 v-70 h44 v70 q0 64 -64 64 q-64 0 -64 -64z" fill="#e63946" {S}/><path d="M56 60 h44 v26 h-44z M140 60 h44 v26 h-44z" fill="#f1faee" {S}/><path d="M28 40 l14 10 M212 40 l-14 10 M120 20 v14" {S}/>' + eyes(120, 170, r=11) ),
    "inchworm": ("#fefae0", f'<path d="M44 190 q-6 -30 30 -30 h120 v30z" fill="#ffb4a2" {S}/><path d="M178 90 v-36 M196 92 l14 -32" {S}/><circle cx="178" cy="50" r="8" fill="#ffb4a2" {S}/><circle cx="212" cy="56" r="8" fill="#ffb4a2" {S}/><circle cx="110" cy="118" r="62" fill="#e9c46a" {S}/><path d="M110 118 m-34 0 a34 34 0 1 1 34 34 a20 20 0 1 1 20 -20" fill="none" {S}/>' + eyes(184, 170, gap=24, r=9)),
    "lackey": ("#dee2e6", f'<path d="M40 150 h160 v14 h-160z" fill="#adb5bd" {S}/><path d="M56 150 q0 -74 64 -74 q64 0 64 74z" fill="#f8f9fa" {S}/><circle cx="120" cy="66" r="12" fill="#adb5bd" {S}/><path d="M96 164 l24 24 24 -24z" fill="{INK}" {S}/><path d="M78 108 q10 -18 28 -22" fill="none" stroke="#ced4da" stroke-width="7" stroke-linecap="round"/>' + eyes(120, 122) + smile(120, 140, 16)),
    "leaptoad": ("#fcf6bd", f'<path d="M120 40 v70" {S}/><path d="M76 44 h88" {S}/><path d="M94 110 h52 M100 126 h40 M94 142 h52 M100 158 h40" stroke="#6c757d" stroke-width="7" stroke-linecap="round"/><rect x="84" y="84" width="72" height="32" rx="12" fill="#06d6a0" {S}/><path d="M92 176 h56 v18 h-56z" fill="#ef476f" {S}/><path d="M60 206 q-8 -14 8 -16 M180 206 q8 -14 -8 -16" fill="none" {S}/>' + eyes(120, 98, gap=28, r=9)),
    "legs": ("#f1faee", f'<path d="M80 196 l18 -150 h44 l18 150z" fill="#bc6c25" {S}/><path d="M120 176 l-34 -104" {S}/><circle cx="86" cy="72" r="10" fill="#ffd166" {S}/><path d="M102 120 h36 M100 140 h40" stroke="#fefae0" stroke-width="4"/>' + eyes(120, 160, gap=28, r=10) ),
    "lovable_loser": ("#e2ece9", f'<path d="M64 96 q-34 10 -22 56 q22 6 30 -20z M176 96 q34 10 22 56 q-22 6 -30 -20z" fill="#a98467" {S}/><ellipse cx="120" cy="130" rx="60" ry="62" fill="#ddb892" {S}/><ellipse cx="120" cy="156" rx="14" ry="10" fill="{INK}"/><path d="M120 166 v10 q-12 10 -22 2 M120 176 q12 10 22 2" fill="none" {S}/><path d="M84 96 l22 8 M156 96 l-22 8" {S}/>' + eyes(120, 122, look=(0, 4))),
    "magician": ("#2b9348", f'<path d="M120 196 q-40 -40 -64 -34 q-30 -44 16 -56 q-12 -50 40 -40 q24 -34 48 4 q50 -2 30 44 q40 22 2 56 q-30 -14 -72 26z" fill="#80ed99" {S}/><path d="M120 196 q10 -50 0 -90" fill="none" {S}/>' + eyes(120, 116) + smile(120, 142)),
    "mastermind": ("#3a0ca3", f'<path d="M60 70 q60 -40 120 0 v76 q-60 60 -120 0z" fill="#f8f9fa" {S}/><ellipse cx="120" cy="112" rx="34" ry="24" fill="#4cc9f0" {S}/><circle cx="120" cy="112" r="12" fill="{INK}"/><circle cx="125" cy="107" r="4" fill="#fff"/><path d="M40 196 l18 -22 M200 196 l-18 -22 M120 208 v-22" stroke="#ffd166" stroke-width="6" stroke-linecap="round"/>'),
    "mouth": ("#6c757d", f'<ellipse cx="120" cy="140" rx="92" ry="54" fill="#343a40" {S}/><ellipse cx="120" cy="148" rx="66" ry="34" fill="#0b090a" {S}/><path d="M66 140 l12 16 12 -18 12 18 12 -18 12 18 12 -18 12 18 12 -16" fill="none" stroke="#f8f9fa" stroke-width="5" stroke-linejoin="round"/>' + eyes(120, 92, gap=50, r=15, look=(0, 5))),
    "party_animal": ("#14213d", f'<path d="M50 200 l140 -18 M50 182 l140 18" stroke="#7f5539" stroke-width="16" stroke-linecap="round"/><path d="M120 30 q60 60 40 110 q-10 40 -40 40 q-30 0 -40 -40 q-12 -40 20 -64 q0 30 14 30 q-14 -40 6 -76z" fill="#fb8500" {S}/><path d="M120 100 q24 30 12 54 q-6 16 -12 16 q-22 -6 -14 -34z" fill="#ffd166"/>' + eyes(120, 138, gap=30, r=10) ),
    "romantic": ("#ffc8dd", f'<path d="M120 198 q-90 -60 -74 -112 q16 -40 74 -4 q58 -36 74 4 q16 52 -74 112z" fill="#ff4d6d" {S}/><path d="M30 60 l40 26 M70 86 l-18 -4 M70 86 l-6 -18" {S}/>' + eyes(120, 112) + smile(120, 140)),
    "rocket_scientist": ("#1d3557", f'<path d="M176 60 q16 -26 34 -22" fill="none" stroke="#ffd166" stroke-width="5" stroke-linecap="round"/><path d="M210 30 l4 10 10 2 -8 6 2 10 -8 -6 -8 6 2 -10 -8 -6 10 -2z" fill="#ffd166"/><rect x="60" y="64" width="120" height="76" rx="14" fill="#e63946" transform="rotate(-18 120 120)" {S}/><path d="M92 92 l-8 52 M140 76 l-8 52" stroke="#ffd166" stroke-width="8" transform="rotate(-18 120 120)"/>' + eyes(118, 142, gap=30, r=11) + smile(120, 164, 18)),
    "scoocher": ("#f8edeb", f'<path d="M48 200 q-10 -110 72 -150 q82 40 72 150 q-24 -18 -36 0 q-18 -18 -36 0 q-18 -18 -36 0 q-18 -18 -36 0z" fill="#495057" {S}/>' + eyes(120, 118, r=15) + f'<ellipse cx="120" cy="158" rx="10" ry="12" fill="{INK}"/>'),
    "sisyphus": ("#d0f4de", f'<path d="M120 20 v50" {S}/><circle cx="120" cy="20" r="8" fill="#fff" {S}/><circle cx="120" cy="136" r="68" fill="#ff006e" {S}/><circle cx="120" cy="136" r="48" fill="#ffbe0b" {S}/>' + eyes(120, 128) + smile(120, 154)),
    "skipper": ("#fff3b0", f'<path d="M36 150 h120 v-34 l52 54 -52 54 v-34 h-120z" fill="#3a86ff" transform="translate(0 -44)" {S}/><path d="M24 184 h30 M64 184 h30 M104 184 h30" stroke="#8d99ae" stroke-width="12" stroke-linecap="round"/>' + eyes(110, 126, gap=30, r=11) ),
    "stickler": ("#f8f9fa", f'<path d="M56 196 v-96 q0 -40 64 -40 q64 0 64 40 v96z" fill="#fff" {S}/><path d="M78 68 v128 M106 60 v136 M134 60 v136 M162 68 v128" stroke="{INK}" stroke-width="12"/><rect x="150" y="30" width="40" height="56" rx="6" fill="#ffd60a" transform="rotate(14 170 58)" {S}/><rect x="76" y="104" width="88" height="56" rx="20" fill="#ffe5d9" {S}/>' + eyes(120, 124, gap=30, r=10) + f'<path d="M106 148 h28" {S}/>'),
    "suckerfish": ("#bee1e6", f'<path d="M64 196 v-70 q0 -28 24 -28 h8 q20 0 20 22 v-70 q0 -18 18 -18 q18 0 18 18 v66 q30 0 30 34 v46z" fill="#fca311" {S}/><path d="M152 116 h-30 M152 140 h-30" {S}/>' + eyes(112, 160, gap=28, r=10) + smile(112, 180, 16)),
    "third_wheel": ("#ffd6a5", f'<path d="M150 56 h44 v150 h-44z" fill="#9b5de5" {S}/><circle cx="162" cy="134" r="5" fill="#ffd166"/><path d="M36 206 v-90 q0 -50 44 -50 q44 0 44 50 v90z" fill="#00bbf9" {S}/><path d="M52 40 l8 20 M80 30 v22 M108 40 l-8 20" {S}/>' + eyes(80, 124, gap=30, r=11) + smile(80, 150)),
    "twin": ("#e5e5e5", f'<ellipse cx="150" cy="130" rx="52" ry="64" fill="#adb5bd" opacity=".6" {S}/><ellipse cx="100" cy="130" rx="52" ry="64" fill="#f8f9fa" {S}/><path d="M60 100 q40 -50 80 0" fill="none" {S}/><path d="M68 150 q32 30 64 0 v40 h-64z" fill="#ef233c" {S}/>' + eyes(100, 124)),
}


# --- the second set ---------------------------------------------------------------------------
def blob(fill, rx=62, ry=62, cy=130):
    return f'<ellipse cx="120" cy="{cy}" rx="{rx}" ry="{ry}" fill="{fill}" {S}/>'


def box(fill, x=60, y=76, w=120, h=110, r=18):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" {S}/>'


def face(y=126, w=22):
    return eyes(120, y) + smile(120, y + 26, w)


def star(x, y, r=12, fill="#ffd166"):
    return f'<path transform="translate({x} {y}) scale({r / 12})" d="M0 -12 3 -4 12 -4 5 2 7 11 0 6 -7 11 -5 2 -12 -4 -3 -4z" fill="{fill}" stroke="{INK}" stroke-width="2.5" stroke-linejoin="round"/>'


def pip(x, y, r=7, fill=None):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill or INK}"/>'


RACERS.update({
    "bite_mark": ("#1d2d50", f'<circle cx="120" cy="118" r="72" fill="#fff8d6" {S}/><circle cx="92" cy="92" r="11" fill="#e9dfa6"/><circle cx="150" cy="144" r="15" fill="#e9dfa6"/><circle cx="142" cy="84" r="7" fill="#e9dfa6"/>' + eyes(120, 112) + f'<path d="M98 140 l7 12 7 -12 8 12 8 -12 7 12 7 -12" fill="#fff" {S}/>'),
    "blunderdog": ("#bde0fe", f'<path d="M52 70 q-10 96 76 110 q46 4 62 -34 q-34 24 -70 -4 q-36 -30 -22 -72z" fill="#e07a5f" {S}/><path d="M176 60 q-40 -26 -70 0" fill="none" {S}/><path d="M106 60 l4 -18 M106 60 l18 4" {S}/>' + eyes(98, 96, gap=30, r=11) + smile(100, 118, 18)),
    "cheatah": ("#2a9d8f", f'<rect x="50" y="62" width="92" height="128" rx="12" fill="#fff" transform="rotate(-10 96 126)" {S}/><rect x="98" y="62" width="92" height="128" rx="12" fill="#fff" transform="rotate(10 144 126)" {S}/><path d="M144 92 l14 20 -14 20 -14 -20z" fill="#e63946" transform="rotate(10 144 126)"/>' + eyes(140, 140, gap=30, r=11) + smile(140, 162, 18)),
    "critic": ("#f1e3d3", f'<rect x="108" y="130" width="24" height="70" rx="8" fill="#b08968" {S}/>' + box("#3d405b", 52, 52, 136, 92, 14) + f'<text x="120" y="88" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="30" fill="#ffd166">10</text>' + eyes(120, 116, r=10) ),
    "diva": ("#3c096c", f'<path d="M120 10 l-70 200 h140z" fill="#fff3b0" opacity=".55"/><path d="M92 34 h56 l-10 26 h-36z" fill="#adb5bd" {S}/>' + blob("#ff70a6", 50, 54, 142) + star(74, 84) + star(170, 96, 9) + face(136)),
    "doppelgangster": ("#ced4da", f'<path d="M56 204 v-70 q0 -44 64 -44 q64 0 64 44 v70z" fill="#343a40" {S}/><ellipse cx="120" cy="108" rx="50" ry="46" fill="#f4d6b0" {S}/><path d="M66 100 h108 v24 q-54 18 -108 0z" fill="{INK}" {S}/>' + eyes(120, 110, r=9) + f'<path d="M66 86 q54 -44 108 0z" fill="#495057" {S}/>' + smile(120, 136, 18)),
    "gloth": ("#b7e4c7", f'<path d="M24 92 q96 90 192 0" fill="none" stroke="#bc6c25" stroke-width="10" stroke-linecap="round"/><path d="M40 104 q80 96 160 0 q-80 30 -160 0z" fill="#ffb4a2" {S}/><ellipse cx="120" cy="112" rx="40" ry="30" fill="#84a59d" {S}/><path d="M98 108 q8 8 16 0 M126 108 q8 8 16 0" fill="none" {S}/>' + smile(120, 122, 14) + f'<text x="176" y="62" font-family="Arial Black, Arial, sans-serif" font-size="24" fill="{INK}">z</text><text x="194" y="44" font-family="Arial Black, Arial, sans-serif" font-size="16" fill="{INK}">z</text>'),
    "hog_knight": ("#ffe5b4", f'<ellipse cx="120" cy="158" rx="78" ry="42" fill="#b08968" {S}/><path d="M60 190 v20 M96 196 v16 M146 196 v16 M180 190 v20" {S}/><path d="M186 140 q30 -10 30 20" fill="none" {S}/><circle cx="110" cy="92" r="38" fill="#e63946" {S}/><path d="M74 84 q36 -50 72 0z" fill="#ffd166" {S}/>' + eyes(110, 98, gap=28, r=10) + smile(110, 116, 16)),
    "hopfrog": ("#d8f3dc", f'<path d="M60 70 q-30 -40 -10 -50 M180 70 q30 -40 10 -50" fill="none" {S}/><path d="M70 190 l-34 14 M170 190 l34 14 M82 176 l-30 -30 M158 176 l30 -30" {S}/>' + blob("#52b788", 46, 66, 128) + face(110)),
    "hotel": ("#a2d2ff", box("#f8f9fa", 64, 60, 112, 140, 10) + f'<path d="M28 118 h150" stroke="#e63946" stroke-width="14" stroke-linecap="round"/><path d="M28 118 h150" stroke="#fff" stroke-width="14" stroke-dasharray="20 20" stroke-linecap="butt"/><circle cx="120" cy="176" r="15" fill="#ffd166" {S}/>' + eyes(120, 88, r=11)),
    "icarus": ("#0b132b", f'<path d="M30 210 q30 -70 76 -98" fill="none" stroke="#ffd166" stroke-width="16" stroke-linecap="round"/><path d="M48 214 q20 -50 56 -76" fill="none" stroke="#fb8500" stroke-width="10" stroke-linecap="round"/><circle cx="138" cy="94" r="52" fill="#8ecae6" {S}/>' + star(40, 50, 8) + star(196, 170, 10) + eyes(138, 88) + smile(138, 112)),
    "kingtripper": ("#fefae0", f'<rect x="34" y="96" width="22" height="104" rx="6" fill="#bc6c25" {S}/><rect x="184" y="96" width="22" height="104" rx="6" fill="#bc6c25" {S}/><path d="M56 126 q64 30 128 0" fill="none" stroke="#e63946" stroke-width="7" stroke-linecap="round"/><circle cx="45" cy="84" r="20" fill="#ffd166" {S}/>' + eyes(45, 82, gap=16, r=6, look=(2, 1)) + f'<circle cx="195" cy="84" r="20" fill="#ffd166" {S}/>' + eyes(195, 82, gap=16, r=6, look=(-2, 1))),
    "kraken": ("#f4a261", f'<ellipse cx="120" cy="106" rx="76" ry="62" fill="none" stroke="#7f5539" stroke-width="14"/><path d="M178 148 q20 40 -10 62" fill="none" stroke="#7f5539" stroke-width="14" stroke-linecap="round"/><ellipse cx="120" cy="106" rx="76" ry="62" fill="none" stroke="{INK}" stroke-width="3" stroke-dasharray="8 10"/>' + eyes(120, 100) + smile(120, 124)),
    "le_saboteur": ("#5a189a", box("#f8f9fa", 60, 60, 120, 120, 22) + pip(88, 88, 11, "#e63946") + pip(152, 152, 11, "#e63946") + f'<path d="M150 74 l-18 30 14 4 -20 34" fill="none" stroke="#ffd60a" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>' + eyes(118, 120, gap=28, r=10, look=(0, 4)) + f'<path d="M106 150 q12 -10 24 0" fill="none" {S}/>'),
    "magical_athlete": ("#ffadad", f'<path d="M52 204 v-104 q0 -62 68 -62 q68 0 68 62 v104z" fill="#9d4edd" {S}/><path d="M74 108 q46 -50 92 0 v34 h-92z" fill="#ffd166" {S}/><rect x="74" y="156" width="92" height="34" rx="8" fill="#3c096c" {S}/>' + "".join(pip(86 + n * 14, 173, 4, "#ffd166") for n in range(6)) + eyes(120, 120, r=10) ),
    "mole": ("#48cae4", f'<path d="M0 150 q30 -16 60 0 t60 0 t60 0 t60 0 v90 h-240z" fill="#0077b6"/><path d="M120 60 v-34 h26" fill="none" {S}/><rect x="60" y="92" width="120" height="84" rx="42" fill="#ffd60a" {S}/><rect x="92" y="62" width="56" height="32" rx="10" fill="#ffd60a" {S}/><circle cx="92" cy="134" r="14" fill="#caf0f8" {S}/><circle cx="148" cy="134" r="14" fill="#caf0f8" {S}/>' + pip(95, 136, 6) + pip(151, 136, 6)),
    "mr_dice_guy": ("#ffd166", "".join(f'<rect x="{x}" y="{y}" width="48" height="48" rx="10" fill="#fff" transform="rotate({a} {x + 24} {y + 24})" {S}/>' + pip(x + 24, y + 24, 5) for x, y, a in ((40, 40, -10), (152, 44, 12), (30, 150, 8), (160, 152, -8))) + box("#e63946", 72, 72, 96, 96, 18) + eyes(120, 110, gap=30, r=11) + smile(120, 136, 26)),
    "mush": ("#e9edc9", f'<path d="M120 196 l-20 -18 h40z" fill="#fb8500" {S}/><ellipse cx="120" cy="130" rx="60" ry="64" fill="{INK}" {S}/><ellipse cx="120" cy="150" rx="34" ry="36" fill="#f8f9fa"/><path d="M168 96 l40 14 -40 12z" fill="#fb8500" {S}/>' + eyes(126, 100, gap=30, r=11) + star(60, 66, 14) + star(46, 100, 8, "#4cc9f0")),
    "nemesis": ("#ffc8dd", f'<path d="M70 70 l-18 -34 34 16z M170 70 l18 -34 -34 16z" fill="#c1121f" {S}/>' + blob("#e63946", 62, 60, 132) + f'<path d="M82 104 l28 12 M158 104 l-28 12" {S}/>' + eyes(120, 128, r=11) + f'<path d="M104 160 q16 -12 32 0" fill="none" {S}/>'),
    "nepo_baby": ("#caf0f8", f'<path d="M150 40 q40 0 40 34 q0 30 -34 32 l-60 70 q-10 12 -20 4 q-8 -10 4 -20 l64 -62 q-30 -6 -30 -30 q4 -28 36 -28z" fill="#dee2e6" {S}/><ellipse cx="152" cy="72" rx="22" ry="18" fill="#f8f9fa" {S}/>' + eyes(152, 70, gap=18, r=6) + star(60, 60, 14) + star(196, 170, 9)),
    "null": ("#343a40", box("#adb5bd", 44, 60, 152, 116, 18) + f'<rect x="58" y="74" width="124" height="88" rx="10" fill="#f8f9fa" {S}/>' + "".join(f'<path d="M62 {y} h116" stroke="#6c757d" stroke-width="{w}" stroke-dasharray="{d}"/>' for y, w, d in ((84, 5, "9 5 3 7"), (100, 7, "4 9 12 3"), (146, 5, "7 3 5 11"), (156, 4, "3 6"))) + f'<path d="M96 176 l-12 28 M144 176 l12 28 M96 60 l-24 -34 M144 60 l24 -34" {S}/>' + eyes(120, 122, r=11, look=(0, 0))),
    "overtaker": ("#e9c46a", f'<path d="M64 92 q-34 30 -20 84 q26 0 28 -40z M176 92 q34 30 20 84 q-26 0 -28 -40z" fill="#7f5539" {S}/><ellipse cx="120" cy="124" rx="56" ry="64" fill="#b08968" {S}/><ellipse cx="120" cy="158" rx="30" ry="24" fill="#ddb892" {S}/><ellipse cx="120" cy="146" rx="13" ry="9" fill="{INK}"/><path d="M120 156 v12" {S}/>' + eyes(120, 110, r=11, look=(0, 4))),
    "party_pooper": ("#dee2e6", f'<circle cx="120" cy="112" r="64" fill="#f8f9fa" {S}/><path d="M120 112 v-40 M120 112 l28 16" {S}/><path d="M92 54 l-16 -20 M148 54 l16 -20" {S}/><circle cx="74" cy="32" r="9" fill="#e63946" {S}/><circle cx="166" cy="32" r="9" fill="#e63946" {S}/><path d="M80 190 l-10 16 M160 190 l10 16" {S}/>' + eyes(120, 140, gap=30, r=9, look=(0, 3)) + f'<path d="M106 162 h28" {S}/>'),
    "penguin": ("#e0fbfc", f'<path d="M30 168 q60 30 180 -6 l-6 22 q-110 30 -170 8z" fill="#e63946" {S}/><path d="M36 196 q70 24 176 -10" fill="none" {S}/><ellipse cx="116" cy="124" rx="56" ry="46" fill="#3d405b" transform="rotate(-8 116 124)" {S}/><ellipse cx="124" cy="136" rx="34" ry="24" fill="#f8f9fa" transform="rotate(-8 124 136)"/><path d="M176 112 l28 6 -26 10z" fill="#fb8500" {S}/>' + eyes(146, 104, gap=24, r=9)),
    "show_off": ("#fff3b0", f'<path d="M20 200 q50 -90 110 -90 l90 -40" fill="none" stroke="#e63946" stroke-width="14" stroke-linecap="round"/><path d="M96 88 q40 -50 80 0 v30 h-80z" fill="#3a86ff" {S}/><rect x="104" y="96" width="56" height="26" rx="8" fill="#fff" {S}/>' + eyes(132, 108, gap=24, r=7) + f'<path d="M96 118 h80 l-10 34 h-60z" fill="#ffd166" {S}/><path d="M176 60 l34 -12 M180 78 l30 4" stroke="#fb8500" stroke-width="6" stroke-linecap="round"/>'),
    "soulmate": ("#fefae0", f'<ellipse cx="112" cy="152" rx="62" ry="46" fill="#ffd60a" {S}/><circle cx="150" cy="96" r="40" fill="#ffd60a" {S}/><path d="M184 96 l30 8 -30 10z" fill="#fb8500" {S}/><path d="M60 150 q30 -20 56 4" fill="none" {S}/>' + eyes(154, 88, gap=26, r=9) + f'<path d="M52 62 q-14 -18 -26 0 q-4 14 26 30 q30 -16 26 -30 q-12 -18 -26 0z" fill="#ff4d6d" {S}/>'),
    "speed_demon": ("#22223b", f'<path d="M20 150 h60 M10 126 h50 M26 174 h44" stroke="#fb8500" stroke-width="9" stroke-linecap="round"/><path d="M76 164 q10 -60 80 -64 q50 0 64 64z" fill="#e63946" {S}/><circle cx="108" cy="170" r="24" fill="{INK}" stroke="#f8f9fa" stroke-width="6"/><circle cx="188" cy="172" r="18" fill="{INK}" stroke="#f8f9fa" stroke-width="6"/>' + eyes(156, 128, gap=26, r=9)),
    "spoilsport": ("#90a4ae", f'<path d="M56 130 q-30 -6 -24 -34 q8 -26 36 -18 q10 -34 50 -30 q34 2 42 32 q40 -6 46 26 q0 28 -32 26z" fill="#495057" {S}/><path d="M76 150 l-10 26 M116 152 l-10 30 M156 150 l-10 26 M190 146 l-8 20" stroke="#4cc9f0" stroke-width="7" stroke-linecap="round"/>' + eyes(118, 92, look=(0, 4)) + f'<path d="M106 120 q12 -10 24 0" fill="none" {S}/>'),
    "stepdad": ("#d0f4de", f'<path d="M150 44 q34 4 30 40 l-18 -8 -60 84 -22 -16 60 -84z" fill="#adb5bd" {S}/><circle cx="84" cy="150" r="52" fill="#3a86ff" {S}/><path d="M40 124 q44 -40 88 0z" fill="#ffd166" {S}/>' + eyes(84, 152, gap=30, r=11) + smile(84, 174)),
    "streaker": ("#bde0fe", f'<path d="M24 180 q40 -10 60 -40" fill="none" stroke="#fff" stroke-width="6" stroke-dasharray="4 12" stroke-linecap="round"/><path d="M60 150 l150 -84 -56 124 -26 -40z" fill="#f8f9fa" {S}/><path d="M210 66 l-82 84" {S}/>' + eyes(160, 110, gap=22, r=8)),
    "stunner": ("#240046", f'<path d="M120 12 v34" {S}/><circle cx="120" cy="118" r="70" fill="#ced4da" {S}/><path d="M50 118 h140 M62 84 h116 M62 152 h116 M120 48 v140 M88 54 q-16 64 0 128 M152 54 q16 64 0 128" fill="none" stroke="{INK}" stroke-width="2.5"/>' + star(42, 56, 12) + star(204, 70, 9, "#ff70a6") + star(190, 190, 12, "#4cc9f0") + star(40, 180, 8, "#ffd166") + eyes(120, 110) + smile(120, 136)),
    "tail": ("#ffe5d9", box("#e63946", 56, 80, 128, 96, 12) + f'<rect x="96" y="54" width="48" height="28" rx="6" fill="#c1121f" {S}/><rect x="70" y="98" width="34" height="30" rx="5" fill="#fff3b0" {S}/><rect x="136" y="98" width="34" height="30" rx="5" fill="#fff3b0" {S}/><circle cx="86" cy="186" r="20" fill="{INK}" stroke="#adb5bd" stroke-width="6"/><circle cx="154" cy="186" r="20" fill="{INK}" stroke="#adb5bd" stroke-width="6"/><path d="M184 150 h34" {S}/>' + smile(120, 142, 26)),
    "the_hose": ("#b7e4c7", f'<path d="M120 196 v-70" stroke="#6c757d" stroke-width="12" stroke-linecap="round"/><path d="M84 126 h72 v-24 q-36 -20 -72 0z" fill="#fb8500" {S}/><path d="M92 86 q-30 -50 -64 -34 M120 80 v-56 M148 86 q30 -50 64 -34 M104 82 q-10 -40 -36 -56 M136 82 q10 -40 36 -56" fill="none" stroke="#4cc9f0" stroke-width="6" stroke-dasharray="3 12" stroke-linecap="round"/>' + eyes(120, 112, gap=26, r=8)),
    "understudy": ("#ffd6a5", f'<path d="M150 150 q50 30 40 70 q-40 -6 -56 -44z" fill="#e63946" {S}/><ellipse cx="112" cy="126" rx="56" ry="66" fill="#2dc653" {S}/><path d="M92 62 q-10 -34 22 -40 q-4 24 14 34z" fill="#ffd60a" {S}/><path d="M56 118 q-34 4 -26 34 q22 4 34 -14z" fill="#ffd60a" {S}/><ellipse cx="124" cy="150" rx="26" ry="22" fill="#f8f9fa" opacity=".5"/>' + eyes(100, 108, gap=30, r=11, look=(-3, 2))),
    "re_runner": ("#a8dadc", f'<path d="M66 92 q-36 8 -26 60 q24 4 32 -22z M174 92 q36 8 26 60 q-24 4 -32 -22z" fill="#7f5539" {S}/><ellipse cx="120" cy="128" rx="58" ry="62" fill="#f8f9fa" {S}/><path d="M64 96 q56 -30 112 0 v18 q-56 -22 -112 0z" fill="#e63946" {S}/><ellipse cx="120" cy="150" rx="12" ry="9" fill="{INK}"/><path d="M112 168 q8 26 16 0z" fill="#ff8fab" {S}/>' + eyes(120, 124, gap=30, r=11)),
    "switcharoo": ("#f72585", f'<path d="M92 70 q-16 -50 6 -56 q14 22 8 56z M148 70 q16 -50 -6 -56 q-14 22 -8 56z" fill="#e07a5f" {S}/><ellipse cx="120" cy="128" rx="54" ry="66" fill="#f4a261" {S}/><path d="M86 156 h68 v34 q-34 16 -68 0z" fill="#fefae0" {S}/><ellipse cx="120" cy="134" rx="9" ry="7" fill="{INK}"/><path d="M30 120 h30 l-10 -10 M210 150 h-30 l10 10" fill="none" {S}/>' + eyes(120, 106, gap=30, r=11)),
})


def racer_svg(bg, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 240 240">'
            f'<rect width="240" height="240" rx="120" fill="{bg}"/>'
            f'<circle cx="120" cy="120" r="116" fill="none" stroke="{INK}" stroke-width="6"/>'
            f'<g>{body}</g></svg>\n')


def chip(kind, value):
    if kind == "gold-trophy":
        art = (f'<circle cx="60" cy="60" r="54" fill="#ffd166" {S}/>'
               f'<path d="M36 30 h48 v22 q0 26 -24 26 q-24 0 -24 -26z" fill="#ffb703" {S}/>'
               f'<path d="M36 36 h-12 q0 22 16 24 M84 36 h12 q0 22 -16 24 M60 78 v12 M44 94 h32" fill="none" {S}/>')
        y = 60
    elif kind == "silver-rosette":
        art = (f'<path d="M44 76 l-8 34 24 -14 24 14 -8 -34z" fill="#4895ef" {S}/>'
               f'<circle cx="60" cy="52" r="40" fill="#dee2e6" {S}/><circle cx="60" cy="52" r="27" fill="#f8f9fa" {S}/>')
        y = 62
    else:
        art = f'<path d="M60 8 l15 34 37 4 -28 25 8 37 -32 -19 -32 19 8 -37 -28 -25 37 -4z" fill="#ffd166" {S}/>'
        y = 74
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 120 120">{art}'
            f'<text x="60" y="{y}" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" '
            f'font-size="26" fill="{INK}">{value}</text></svg>\n')


def main():
    (OUT / "racers").mkdir(parents=True, exist_ok=True)
    (OUT / "chips").mkdir(parents=True, exist_ok=True)
    for racer_id, (bg, body) in RACERS.items():
        (OUT / "racers" / f"{racer_id}.svg").write_text(racer_svg(bg, body))
    for value in (3, 4, 5):
        (OUT / "chips" / f"gold-trophy-{value}.svg").write_text(chip("gold-trophy", value))
    for value in (1, 2, 3):
        (OUT / "chips" / f"silver-rosette-{value}.svg").write_text(chip("silver-rosette", value))
    (OUT / "chips" / "star-1.svg").write_text(chip("star", 1))
    print(f"wrote {len(RACERS)} racers")


if __name__ == "__main__":
    main()
