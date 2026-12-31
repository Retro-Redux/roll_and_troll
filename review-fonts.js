// REVIEW BUILD ONLY. Not part of the game: a small switch for trying heading and button lettering on the real screens.
// Reading text (rules, logs, card text) always stays in the game's own text font.
(() => {
  const OPTIONS = [
    ["Fredoka (current)", '"Troll Display"'],
    ["Shrikhand", '"Shrikhand"'], ["Righteous", '"Righteous"'], ["Modak", '"Modak"'], ["Lobster", '"Lobster"'],
    ["Bagel Fat One", '"Review Bagel"', "bagel-fat-one"], ["Chango", '"Review Chango"', "chango"], ["Sniglet", '"Review Sniglet"', "sniglet"],
  ];
  const style = document.createElement("style");
  style.textContent = OPTIONS.filter((option) => option[2]).map(([, family, file]) =>
    `@font-face { font-family: ${family}; src: url("review-fonts/${file}.woff2") format("woff2"); font-display: block; }`).join("\n") + `
    #review-fonts { position: fixed; left: 8px; bottom: 8px; z-index: 999; display: flex; gap: 6px; align-items: center; padding: 6px 10px; border: 2px solid #fff; border-radius: 999px;
      background: #1b1b2f; color: #fff; font: 700 13px "Troll Text", sans-serif; opacity: .92; }
    #review-fonts button { min-width: 36px; min-height: 36px; border: 0; border-radius: 50%; background: #ffc914; color: #1b1b2f; font: inherit; font-size: 16px; }
    #review-fonts b { min-width: 9.5em; text-align: center; }`;
  document.head.appendChild(style);
  let at = Math.max(0, OPTIONS.findIndex(([name]) => name === localStorage.getItem("review-lettering")));
  const box = document.createElement("div");
  box.id = "review-fonts";
  box.innerHTML = `<button aria-label="Previous lettering">‹</button><b></b><button aria-label="Next lettering">›</button>`;
  const apply = () => {
    const [name, family] = OPTIONS[at];
    document.documentElement.style.setProperty("--display", `${family}, sans-serif`);
    box.querySelector("b").textContent = name;
    localStorage.setItem("review-lettering", name);
    document.fonts.load(`40px ${family}`).then(() => window.dispatchEvent(new Event("resize")), () => {});
  };
  box.addEventListener("click", (event) => {
    if (event.target.tagName !== "BUTTON") return;
    event.stopPropagation();
    at = (at + (event.target === box.firstChild ? OPTIONS.length - 1 : 1)) % OPTIONS.length;
    apply();
  });
  document.body.appendChild(box);
  apply();
})();
