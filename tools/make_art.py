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
