// Each portrait has a square viewport, including the ones inside the SVG board.
// A racer with no painted portrait yet shows its drawn stand-in (the .svg) instead.
// The idle stays underneath so a missing or slow sheet never blanks the card.
// Where each racer's face is in its 512px portrait: [centre x, centre y, size of the square to show].
// Small round spots (board pieces, the racer list) zoom in on this so the racer is recognisable.
const FACES = {
  alchemist: [240, 220, 260], baba_yaga: [208, 250, 260], banana: [296, 230, 240], blimp: [314, 200, 260],
  centaur: [212, 260, 300], cheerleader: [260, 250, 270], coach: [250, 200, 260], copycat: [238, 148, 230],
  dicemonger: [256, 298, 270], duelist: [254, 238, 270], egg: [272, 288, 270], flip_flop: [220, 212, 300],
  genius: [260, 226, 270], gunk: [248, 256, 270], hare: [276, 216, 300], heckler: [244, 140, 230],
  huge_baby: [262, 216, 280], hypnotist: [240, 296, 270], inchworm: [390, 224, 240], lackey: [238, 204, 270],
  leaptoad: [256, 150, 230], legs: [224, 150, 240], lovable_loser: [322, 184, 270], magician: [230, 234, 270],
  mastermind: [250, 212, 280], mouth: [238, 252, 300], party_animal: [256, 232, 270], rocket_scientist: [284, 252, 270],
  romantic: [252, 232, 270], scoocher: [260, 212, 260], sisyphus: [260, 260, 270], skipper: [308, 210, 250],
  stickler: [256, 240, 270], suckerfish: [264, 220, 280], third_wheel: [302, 210, 250], twin: [230, 240, 270],
  // Second Spin, including the two reserved racers.
  bite_mark: [264, 237, 256], blunderdog: [252, 248, 324], cheatah: [258, 192, 248],
  critic: [241, 205, 244], diva: [271, 203, 216], doppelgangster: [275, 261, 248],
  gloth: [240, 274, 200], hog_knight: [238, 162, 220], hopfrog: [311, 219, 216],
  hotel: [216, 252, 226], icarus: [321, 200, 238], kingtripper: [256, 216, 404],
  kraken: [248, 262, 240], le_saboteur: [247, 293, 208], magical_athlete: [259, 201, 216],
  mole: [300, 234, 268], mr_dice_guy: [256, 249, 243], mush: [315, 188, 204],
  nemesis: [234, 194, 210], nepo_baby: [201, 173, 220], null: [250, 249, 215],
  overtaker: [306, 305, 236], party_pooper: [252, 237, 242], penguin: [324, 269, 220],
  show_off: [242, 161, 220], soulmate: [310, 208, 202], speed_demon: [300, 287, 202],
  spoilsport: [256, 198, 242], stepdad: [248, 231, 219], streaker: [308, 214, 248],
  stunner: [267, 223, 229], tail: [286, 247, 220], the_hose: [275, 263, 201],
  understudy: [280, 212, 223], re_runner: [284, 201, 215], switcharoo: [259, 158, 192],
};
const DEFAULT_FACE = [256, 230, 300];

function faceBox(id) {
  const [x, y, size] = FACES[id] ?? DEFAULT_FACE;
  const clamp = (centre) => Math.min(Math.max(centre - size / 2, 0), 512 - size);
  return `${clamp(x)} ${clamp(y)} ${size} ${size}`;
}

export function portrait(id, { label, token = false, face = token } = {}) {
  const position = token ? 'x="-44" y="-44" width="88" height="88"' : "";
  const access = label ? 'tabindex="0" role="img"' : 'aria-hidden="true"';
  return `<svg class="portrait" data-racer="${id}" viewBox="${face ? faceBox(id) : "0 0 512 512"}" ${position} ${access}>
    ${label ? `<title>${label}</title>` : ""}
    <image href="assets/racers/${id}-idle.webp" width="512" height="512" onerror="this.onerror=null;this.setAttribute('href','assets/racers/${id}.svg')"/>
  </svg>`;
}

export function enablePortraits(root) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const selector = ".card, .seat, .piece, .choice, .podium-step, .breakdown td, .team .portrait, .help-pair, .help-racers article";
  let active, timer;

  function stop() {
    if (!active) return;
    clearInterval(timer);
    active.sheet.remove();
    active = null;
  }

  function start(host) {
    if (!host || reduced.matches || active?.host === host) return;
    const art = host.matches(".portrait") ? host : host.querySelector(".portrait");
    if (!art) return;
    stop();
    const sheet = document.createElementNS("http://www.w3.org/2000/svg", "image");
    active = { host, sheet };
    sheet.setAttribute("pointer-events", "none");
    sheet.setAttribute("width", 2048);
    sheet.setAttribute("height", 1024);
    sheet.addEventListener("error", () => {
      if (active?.sheet === sheet) stop();
    });
    sheet.addEventListener("load", () => {
      if (active?.sheet !== sheet) return;
      let frame = 0;
      timer = setInterval(() => {
        if (!sheet.isConnected) return stop();
        frame = (frame + 1) % 8;
        sheet.setAttribute("x", -512 * (frame % 4));
        sheet.setAttribute("y", frame < 4 ? 0 : -512);
      }, 125);
    }, { once: true });
    sheet.setAttribute("href", `assets/racers/${art.dataset.racer}.webp`);
    art.append(sheet);
  }

  // Delegate across screen replacements. Crossing a label or badge within
  // the same card must not restart its loop or interfere with clicks.
  root.addEventListener("pointerover", e => {
    if (e.pointerType !== "touch") start(e.target.closest(selector));
  });
  root.addEventListener("pointerout", e => {
    if (active?.host.contains(e.target) && !active.host.contains(e.relatedTarget)) stop();
  });
  root.addEventListener("focusin", e => {
    if (e.target.matches(":focus-visible")) start(e.target.closest(selector));
  });
  root.addEventListener("focusout", e => {
    if (active?.host.contains(e.target)) stop();
  });
  root.addEventListener("pointerdown", e => {
    if (e.pointerType === "touch") start(e.target.closest(selector));
  });
  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, e => {
      if (e.pointerType === "touch") stop();
    });
  }
  reduced.addEventListener("change", stop);
  window.addEventListener("blur", stop);
  document.addEventListener("visibilitychange", stop);
}
