// Each portrait has a square viewport, including the ones inside the SVG board.
// A racer with no painted portrait yet shows its drawn stand-in (the .svg) instead.
// The idle stays underneath so a missing or slow sheet never blanks the card.
export function portrait(id, { label, token = false } = {}) {
  const position = token ? 'x="-44" y="-44" width="88" height="88"' : "";
  const access = label ? 'tabindex="0" role="img"' : 'aria-hidden="true"';
  return `<svg class="portrait" data-racer="${id}" viewBox="0 0 512 512" ${position} ${access}>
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
