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

const audienceToggle = document.getElementById("audience-toggle");
if (audienceToggle) {
  audienceToggle.hidden = false;
  audienceToggle.addEventListener("click", () => {
    const expanded = audienceToggle.getAttribute("aria-expanded") !== "true";
    audienceToggle.setAttribute("aria-expanded", String(expanded));
    document.querySelector(".overview").classList.toggle("show-counts", expanded);
    if (expanded) document.getElementById("reach-updated").scrollIntoView({ block: "nearest" });
  });
}

// ---- Reach ledger ----
// Numbers count up from zero the first time the section comes into view, with
// the bars growing alongside. Hovering a row interrupts the count and shows
// that platform on its own.
const reachGrid = document.getElementById("reach-grid");
if (reachGrid) {
  const totalEl = document.getElementById("reach-total");
  const labelEl = document.getElementById("reach-label");
  const updatedEl = document.getElementById("reach-updated");
  const ledgerRows = [...document.querySelectorAll(".ledger-row")];
  const fmt = n => n.toLocaleString("en-US");
  const hover = matchMedia("(hover: hover) and (pointer: fine) and (min-width: 1025px)");
  const quiet = !hover.matches || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const COUNT_DURATION = 1400;

  // One token per element: starting a new count or setting a value directly
  // makes any count still running on that element stop.
  const countTokens = new WeakMap();

  function setNumber(el, n) {
    countTokens.set(el, (countTokens.get(el) || 0) + 1);
    el.textContent = fmt(n);
  }

  function countUp(el, to) {
    setNumber(el, quiet ? to : 0);
    if (quiet) return;
    const token = countTokens.get(el);
    const start = performance.now();
    const step = now => {
      if (countTokens.get(el) !== token) return;
      const p = Math.min((now - start) / COUNT_DURATION, 1);
      el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  let reachData = null;
  let reachInView = quiet;
  let reachCounted = false;

  function runCount() {
    if (reachCounted || !reachData || !reachInView) return;
    reachCounted = true;
    const { counts, total } = reachData;
    countUp(totalEl, total);
    ledgerRows.forEach((row, i) => {
      countUp(row.querySelector("[data-count]"), counts[i]);
      row.querySelector(".ledger-bar i").style.width = total ? `${(counts[i] / total) * 100}%` : "0";
    });
  }

  if (!quiet) new IntersectionObserver((entries, observer) => {
    if (!entries.some(e => e.isIntersecting)) return;
    reachInView = true;
    observer.disconnect();
    runCount();
  }, { threshold: 0.35 }).observe(totalEl);

  fetch("data/followers.json", { cache: "no-cache" })
    .then(r => {
      if (!r.ok) throw new Error("Follower data unavailable");
      return r.json();
    })
    .then(data => {
      const counts = ledgerRows.map(row => Number(data[row.dataset.platform]) || 0);
      const total = counts.reduce((a, b) => a + b, 0);
      reachData = { counts, total };

      ledgerRows.forEach((row, i) => {
        const focus = () => {
          if (!hover.matches) return;
          reachGrid.classList.add("focused");
          row.classList.add("on");
          setNumber(totalEl, counts[i]);
          labelEl.textContent = row.dataset.label;
        };
        const blur = () => {
          reachGrid.classList.remove("focused");
          row.classList.remove("on");
          setNumber(totalEl, total);
          labelEl.textContent = "combined followers";
        };
        row.addEventListener("mouseenter", focus);
        row.addEventListener("mouseleave", blur);
        row.addEventListener("focus", focus);
        row.addEventListener("blur", blur);
      });

      // A successful feed fetch can still return cached Instagram data, even
      // when Behold's connection is revoked. This is a check time, not freshness.
      const checkedAt = data.checkedAt || data.updatedAt;
      const d = new Date(checkedAt);
      const checked = checkedAt && !Number.isNaN(d.getTime())
        ? ` · checked ${d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}`
        : "";
      const failed = ledgerRows.filter(row => data.platforms?.[row.dataset.platform]?.status === "error")
        .map(row => row.dataset.label);
      updatedEl.textContent = `Audience${checked} · Instagram may be delayed`;
      if (failed.length) updatedEl.textContent += ` · Could not refresh: ${failed.join(", ")}`;
      runCount();
    })
    .catch(() => {
      totalEl.textContent = "—";
      ledgerRows.forEach(row => { row.querySelector("[data-count]").textContent = "—"; });
      updatedEl.textContent = "Follower counts are temporarily unavailable.";
    });
}

// ---- Crosshair cursor (mouse only) ----
const cursor = document.querySelector(".cursor");

if (cursor && matchMedia("(hover: hover) and (pointer: fine)").matches) {
  const pin = cursor.querySelector(".cursor-pin");
  const glow = cursor.querySelector(".cursor-glow");
  let x = 0, y = 0, gx = 0, gy = 0, frame = 0, seen = false;

  // The cross sits exactly on the pointer; only the glow trails behind it.
  const trail = () => {
    gx += (x - gx) * (reduceMotion ? 1 : 0.18);
    gy += (y - gy) * (reduceMotion ? 1 : 0.18);
    glow.style.transform = `translate3d(${gx}px, ${gy}px, 0)`;
    frame = Math.abs(x - gx) + Math.abs(y - gy) > 0.5 ? requestAnimationFrame(trail) : 0;
  };

  document.documentElement.classList.add("has-cursor");

  addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse") return;
    x = e.clientX;
    y = e.clientY;
    if (!seen) { gx = x; gy = y; seen = true; }
    pin.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    cursor.classList.add("is-visible");
    if (!frame) frame = requestAnimationFrame(trail);
  }, { passive: true });

  // Hide when the pointer leaves the window, so the cross never freezes at the edge.
  document.addEventListener("mouseout", e => { if (!e.relatedTarget) cursor.classList.remove("is-visible"); });
  addEventListener("blur", () => cursor.classList.remove("is-visible"));

  document.addEventListener("pointerover", e => {
    cursor.classList.toggle("is-hover", !!e.target.closest("a, button, [role='button']"));
  });
}
