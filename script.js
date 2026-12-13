// Existing shared links continue to reach the original chess study and log.
if (document.body.classList.contains('home') && ['#chess-study', '#work', '#log'].includes(location.hash)) {
  location.replace('chess.html' + location.search + location.hash);
}

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (document.getElementById('splash') && !location.hash && !reduceMotion &&
    performance.getEntriesByType('navigation')[0]?.type !== 'back_forward') {
  const splash = document.getElementById("splash");
  const splashLine = document.getElementById("splash-line");
  const WORD_STAGGER = 45;
  const WORD_TRANSITION = 750;
  const HOLD_AFTER_LAST_WORD = 4300;

  function splitWords(el) {
    let wordIndex = 0;

    function process(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment();
        node.textContent.split(/(\s+)/).forEach(part => {
          if (part.trim() === "") {
            frag.appendChild(document.createTextNode(part));
            return;
          }
          const wrap = document.createElement("span");
          wrap.className = "kw";
          const inner = document.createElement("span");
          inner.className = "kw-inner";
          inner.textContent = part;
          inner.style.setProperty("--d", `${wordIndex * WORD_STAGGER}ms`);
          wordIndex++;
          wrap.appendChild(inner);
          frag.appendChild(wrap);
        });
        return frag;
      }
      const clone = node.cloneNode(false);
      node.childNodes.forEach(child => clone.appendChild(process(child)));
      return clone;
    }

    const frag = document.createDocumentFragment();
    el.childNodes.forEach(child => frag.appendChild(process(child)));
    el.replaceChildren(frag);
  }

  splash.hidden = false;
  splitWords(splashLine);
  document.body.classList.add("splash-active");
  const content = document.querySelectorAll(".strip, .overview");
  content.forEach(el => { el.inert = true; });

  let splashDone = false;
  function dismissSplash() {
    if (splashDone) return;
    splashDone = true;
    splash.classList.add("done");
    splash.inert = true;
    content.forEach(el => { el.inert = false; });
    document.body.classList.remove("splash-active");
    document.dispatchEvent(new Event('introend'));
  }

  // GitHub Pages lets browsers cache files for only ten minutes, so on many
  // visits the font is fetched again. Starting before it arrives would show the
  // line in a fallback face and then visibly swap it. Wait for it instead, but
  // never longer than FONT_WAIT so a slow connection can't hold the page.
  const FONT_WAIT = 1200;
  const wordCount = splashLine.querySelectorAll(".kw").length;

  function startSplash() {
    if (splashDone) return;
    requestAnimationFrame(() => splashLine.classList.add("visible"));
    setTimeout(dismissSplash, wordCount * WORD_STAGGER + WORD_TRANSITION + HOLD_AFTER_LAST_WORD);
  }

  Promise.race([
    document.fonts.load('500 1em "Panchang"').catch(() => {}),
    new Promise(resolve => setTimeout(resolve, FONT_WAIT)),
  ]).then(startSplash);
  splash.addEventListener("click", dismissSplash);
  addEventListener("keydown", e => {
    if (!splashDone && (e.key === " " || e.key === "Enter")) e.preventDefault();
    dismissSplash();
  }, { once: true });
  addEventListener("wheel", dismissSplash, { once: true, passive: true });
  // Let a tap finish on the splash. Removing it on touchstart would
  // send the subsequent click to the project underneath.
  let startY;
  splash.addEventListener("touchstart", e => {
    startY = e.touches[0].clientY;
  }, { passive: true });
  splash.addEventListener("touchmove", e => {
    if (e.touches.length === 1 && startY - e.touches[0].clientY > 55) dismissSplash();
  }, { passive: true });
}

// ---- Age, straight from the birthday so it never goes stale ----
const BIRTH = { year: 2000, month: 10, day: 24 };
const today = new Date();
let age = today.getFullYear() - BIRTH.year;
const hadBirthday =
  today.getMonth() + 1 > BIRTH.month ||
  (today.getMonth() + 1 === BIRTH.month && today.getDate() >= BIRTH.day);
if (!hadBirthday) age--;
const ageStat = document.getElementById("age-stat");
if (ageStat) ageStat.textContent = age;

const profile = document.getElementById('profile');
const profileButton = document.getElementById('profile-open');
if (profile && profileButton) {
  profileButton.hidden = false;
  profileButton.addEventListener('click', () => {
    profile.showModal();
    document.body.classList.add('modal-open');
    document.dispatchEvent(new Event('profilechange'));
  });
  profile.querySelector('button').addEventListener('click', () => profile.close());
  profile.addEventListener('click', event => {
    if (event.target === profile) profile.close();
  });
  profile.addEventListener('close', () => {
    document.body.classList.remove('modal-open');
    document.dispatchEvent(new Event('profilechange'));
  });
}

const breakdown = document.querySelector(".reach-total");
if (breakdown) {
  document.addEventListener("pointerdown", event => {
    if (!breakdown.contains(event.target)) breakdown.open = false;
  });
  breakdown.addEventListener("focusout", () => {
    if (!breakdown.matches(":focus-within")) breakdown.open = false;
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") breakdown.open = false;
  });
}

// ---- Reach ledger ----
const reachGrid = document.getElementById("reach-grid");
if (reachGrid) {
  const totalEl = document.getElementById("reach-total");
  const updatedEl = document.getElementById("reach-updated");
  const ledgerRows = [...document.querySelectorAll(".ledger-row")];
  const fmt = n => n.toLocaleString("en-US");
  fetch("data/followers.json", { cache: "no-cache" })
    .then(r => {
      if (!r.ok) throw new Error("Follower data unavailable");
      return r.json();
    })
    .then(data => {
      const counts = ledgerRows.map(row => {
        const n = data[row.dataset.platform];
        return Number.isSafeInteger(n) && n >= 0 ? n : null;
      });
      const missing = counts.includes(null);
      const total = counts.reduce((a, b) => a + (b ?? 0), 0);
      totalEl.textContent = missing ? "—" : fmt(total);
      const failed = [];
      ledgerRows.forEach((row, i) => {
        const { platform, label } = row.dataset;
        const n = counts[i];
        const unavailable = n === null || data.platforms?.[platform]?.status === "error";
        if (unavailable) failed.push(label);
        row.classList[unavailable ? "add" : "remove"]("delayed");
        row.querySelector("[data-count]").textContent = n === null ? "—" : fmt(n);
        const share = total && !missing ? n / total : 0;
        row.querySelector(".ledger-bar i").style.transform = "scaleX(" + share + ")";
      });

      // The check time describes the snapshot, not the age of Behold's cache.
      const d = new Date(data.checkedAt || data.updatedAt);
      const valid = Number.isFinite(d.getTime());
      const berlin = { timeZone: "Europe/Berlin" };
      const stamp = date => " · checked " + date.toLocaleDateString("en-US", { ...berlin, year: "numeric", month: "short", day: "numeric" })
        + " at " + date.toLocaleTimeString("en-GB", { ...berlin, hour: "2-digit", minute: "2-digit" }) + " Berlin time";
      const instagramCheck = new Date(data.platforms?.instagram?.checkedAt);
      updatedEl.textContent = instagramCheck > d
        ? "Instagram" + stamp(instagramCheck) + " · TikTok and YouTube" + stamp(d)
        : "Audience" + (valid ? stamp(d) : "");
      updatedEl.textContent += " · Instagram may be delayed";
      if (failed.length) updatedEl.textContent += " · Could not refresh: " + failed.join(", ");
      if (failed.length || !valid || Date.now() - d.getTime() > 48 * 3600000) {
        reachGrid.classList.add("delayed");
      }
    })
    .catch(() => {
      reachGrid.classList.add("delayed");
      totalEl.textContent = "—";
      ledgerRows.forEach(row => { row.querySelector("[data-count]").textContent = "—"; });
      updatedEl.textContent = "Follower counts are temporarily unavailable.";
    });
}
