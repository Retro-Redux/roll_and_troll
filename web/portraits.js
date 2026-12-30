// Each portrait has a square viewport, including the ones inside the SVG board.
// A racer with no painted portrait yet shows its drawn stand-in (the .svg) instead.
// The idle stays underneath so a missing or slow sheet never blanks the card.
// Where each racer's face is in its 512px portrait (the first frame of its animation): [centre x, centre y, size of the square to show].
// Small round spots (board pieces, the racer list) zoom in on this so the racer is recognisable.
const FACES = {
  alchemist: [245, 228, 239], baba_yaga: [208, 250, 260], banana: [296, 230, 240], blimp: [323, 205, 256],
  centaur: [212, 260, 300], cheerleader: [260, 250, 270], coach: [255, 189, 257], copycat: [254, 143, 229],
  dicemonger: [255, 284, 280], duelist: [255, 233, 298], egg: [268, 299, 282], flip_flop: [214, 197, 301],
  genius: [260, 226, 270], gunk: [242, 257, 286], hare: [284, 210, 320], heckler: [244, 140, 230],
  huge_baby: [260, 212, 303], hypnotist: [240, 296, 270], inchworm: [371, 222, 281], lackey: [232, 215, 287],
  leaptoad: [256, 150, 230], legs: [224, 150, 240], lovable_loser: [343, 155, 280], magician: [230, 234, 270],
  mastermind: [250, 212, 280], mouth: [238, 252, 300], party_animal: [256, 232, 270], rocket_scientist: [299, 261, 288],
  romantic: [263, 237, 272], scoocher: [258, 209, 268], sisyphus: [253, 251, 275], skipper: [317, 210, 253],
  stickler: [256, 240, 270], suckerfish: [238, 224, 297], third_wheel: [328, 208, 286], twin: [244, 227, 301],
  // Second Spin.
  bite_mark: [283, 228, 276], blunderdog: [251, 235, 339], cheatah: [265, 193, 239],
  critic: [259, 202, 238], diva: [278, 214, 199], doppelgangster: [273, 255, 230],
  gloth: [253, 272, 191], hog_knight: [251, 178, 200], hopfrog: [324, 230, 203],
  hotel: [216, 252, 226], icarus: [330, 197, 234], kingtripper: [256, 216, 404],
  kraken: [248, 262, 240], le_saboteur: [247, 293, 208], magical_athlete: [259, 201, 216],
  mole: [301, 231, 278], mr_dice_guy: [256, 249, 243], mush: [313, 174, 193],
  nemesis: [234, 194, 210], nepo_baby: [201, 173, 220], null: [250, 249, 215],
  overtaker: [306, 305, 236], party_pooper: [252, 237, 242], penguin: [319, 280, 194],
  show_off: [236, 135, 218], soulmate: [310, 208, 202], speed_demon: [315, 293, 198],
  spoilsport: [253, 185, 237], stepdad: [248, 231, 219], streaker: [304, 240, 235],
  stunner: [267, 223, 229], tail: [270, 255, 207], the_hose: [286, 269, 189],
  understudy: [280, 212, 223], re_runner: [276, 201, 217], switcharoo: [265, 157, 183],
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
  const selector = ".card, .seat, .piece, .choice, .podium-step, .breakdown td, .team .portrait, .help-pair, .help-racers article, .manual-cast span, .manual-bubble";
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
