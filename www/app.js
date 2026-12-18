// Portfolio: renders content.json and drives the sideways rooms.
//
// Content shape (a CMS can return the same JSON from any URL; set data-content on #app):
//   site:     { name, role, lead?, intro: [text], links?: [{label, href}], portrait: {src,width,height,alt,flat?},
//               contact: {email, phone, org?}, note? }
//   sections: [{ id, kind, title, navTitle? (shorter, in the list and links), year, role, summary, links?, color, ink?, hidden? (only with ?utkast),
//                items: [ {type:"text", heading?, body?, links?, y}, {type:"image", src, width, height, alt,
//                         size:"s"|"m"|"l", y, caption?, glow?, flat?},
//                         {type:"video", src, poster, width, height, alt, size, y, caption?, tint?} ] }]
//   a video stands still on its first frame with a round play button; it plays with sound, without controls or progress.
//   flat = an image with a transparent background (logo, icon, drawing): no frame shadow, no colour glow.
//   y = "top" | "middle" | "bottom": where the item sits in the room's height.
//   ask = a text that is the interviewer's question: set in italics.
//   picAbove = on a room: on a phone its first picture always stands above the title, smaller if the room is low.
//   more = on a picture: the address of an article about it; the picture viewer shows a «Les mer» button to it.
//   lead = an upright picture that on a phone stands first in the room, before the title, as tall as the room allows.
//
// The motion itself (speed curve, section length, jump thresholds) lives in scroll-model.js.

import { PROFILE, section } from "./scroll-model.js";

const app = document.getElementById("app");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- a small touch you can feel (or hear) ----------
// Android: the phone vibrates briefly. iPhone: Safari has no vibration for web pages, so it gets a soft, low
// "tock" instead (quiet, and silent when the phone is on silent), plus the click Safari gives a switch being
// flipped, where it allows it (only straight after a tap). Never more than one every 120 ms.
const haptic = (() => {
  const canVibrate = typeof navigator.vibrate === "function";
  let ctx = null, last = 0, sw = null;
  const unlock = () => {
    if (canVibrate || ctx) return;
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); ctx.resume?.(); } catch (e) { ctx = null; }
  };
  addEventListener("touchend", unlock, { passive: true, capture: true });
  addEventListener("click", unlock, { capture: true });
  const tock = strength => {
    if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.045);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12 * strength, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.07);
  };
  const flip = () => {
    if (!sw) {
      const l = document.createElement("label"), i = document.createElement("input");
      i.type = "checkbox"; i.setAttribute("switch", ""); i.tabIndex = -1; l.setAttribute("aria-hidden", "true");
      l.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
      l.append(i); document.body.append(l); sw = l;
    }
    sw.click();
  };
  const touch = matchMedia("(pointer: coarse)");   // phones and tablets only
  return (kind = "tick") => {
    if (!touch.matches) return;
    const now = performance.now();
    if (now - last < 120) return;
    last = now;
    if (canVibrate) { try { navigator.vibrate(kind === "land" ? 14 : 8); } catch (e) {} return; }
    try { flip(); } catch (e) {}
    tock(kind === "land" ? 1 : 0.7);
  };
})();

// ---------- tiny DOM helper: text always goes in as text, never as markup ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("--")) el.style.setProperty(k, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const inkFor = hex => {
  const n = parseInt(String(hex).replace("#", ""), 16);
  const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? "#16140f" : "#f6f3ec";
};

// periods: en dash between years, and «dd.» (to this day) after an open end
const period = y => !y ? "" : String(y).replace(/\s*[-–]\s*/g, "–").replace(/–$/, "–dd.");
// only links to other sites open in a new tab; mail, phone and pages of this site open where you are
const linkAttrs = href => /^https?:/.test(href) ? { href, target: "_blank", rel: "noopener" } : { href };
const linkList = links => links?.length ? h("p", { class: "links" }, links.map(l => h("a", linkAttrs(l.href), l.label))) : null;
// a link to an article, like a long button: a small picture inside the frame on the left, the title, an arrow on the right; it opens in a new tab
const artLink = l => {
  const arrow = h("span", { class: "art-arrow", "aria-hidden": "true" });
  arrow.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
  return h("a", { class: "art-link", href: l.href, target: "_blank", rel: "noopener" },
    l.img && h("img", { class: "art-pic", src: l.img, alt: "", loading: "lazy", decoding: "async", draggable: "false" }),
    h("span", { class: "art-t" }, l.meta && h("small", {}, l.meta), h("b", {}, l.title)),
    arrow);
};
const artList = list => list?.length ? h("div", { class: "art-links" }, list.map(artLink)) : null;
// facts in a grid with thin lines, like the title block at the foot of an architect's drawing
// a cell that is a link carries a black arrow, down and to the right, in its bottom right corner
const goArrow = () => { const a = h("span", { class: "go-arr", "aria-hidden": "true" }); a.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4l8 8M12 5.5V12H5.5"/></svg>'; return a; };
const specGrid = it => h("dl", { class: "spec-grid" },
  it.title && h("div", { class: "spec-head" }, h("dt", {}, it.label || "Fakta"), h("dd", {}, it.title)),
  // a row marked "wide" spans both columns; so does a half row left alone at the end
  // a row can name a section ("go"): the cell then links there
  it.rows.map(([k, v, w, go], n, all) => {
    const half = all.filter(r => r[2] !== "wide"), lone = half.length % 2 && all[n] === half[half.length - 1];   // the last of an odd number of half rows
    return h("div", { class: w === "wide" || lone ? "wide" : null }, h("dt", {}, k), h("dd", {}, v?.href ? h("a", { ...linkAttrs(v.href), class: "spec-go" }, v.label, goArrow())
      : go ? h("a", { href: `#${go}`, class: "spec-go", "aria-label": `${k}: ${v}. Gå til seksjonen` }, v, goArrow()) : v));
  }));
// an infobox can carry links to articles: they stand above the grid (under pictures and text they come last)
const specs = it => h("div", { class: `txt specs y-${it.y || "middle"}` }, artList(it.articles), specGrid(it));
// the portrait opens like a picture in the viewer, only with my numbers beside it instead of a caption:
// the same grids as in the rooms, gathered in one place
let statsEl = null, statsFig = null, DATA_SITE = null;
function statsPortrait(fig) {
  statsFig = fig;
  fig.classList.add("stats-pic");
  fig.setAttribute("role", "button"); fig.tabIndex = 0;
  fig.setAttribute("aria-label", "Vis tallene"); fig.setAttribute("aria-haspopup", "dialog");
  fig.title = "Vis statistikk";
  fig.addEventListener("click", ev => { if (!ev.target.closest("a")) openStats(); });
  fig.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openStats(); } });
  return fig;
}
// the opening of the articles: one small title for each article, spread among the pictures. A title can be placed
// in the gallery list with { "type": "title", "sec": "<id>" }; the articles not placed there are spread out evenly
function galleryWithTitles(gallery, sections) {
  const out = [...gallery], placed = new Set(out.filter(x => x.type === "title").map(x => x.sec));
  const rest = sections.filter(s => !placed.has(s.id));
  rest.forEach((s, j) => {
    const n = out.length + 1;
    out.splice(Math.min(out.length, Math.round(((j + 1) * n) / (rest.length + 1))), 0, { type: "title", sec: s.id });
  });
  return out;
}
const flyFrom = (box, src, back) => {
  const to = box.getBoundingClientRect();
  if (!src || !src.width || !to.width) return null;
  const k = [{ transform: `translate(${src.left - to.left}px,${src.top - to.top}px) scale(${src.width / to.width},${src.height / to.height})` }, { transform: "none" }];
  return box.animate(back ? k.reverse() : k, { duration: back ? 360 : 420, easing: "cubic-bezier(.2,.7,.2,1)", fill: back ? "forwards" : "none" });
};
// after a cell of the statistics has taken you to a section, a back arrow stands where the list button was: it brings the numbers back
// the live outline of a round button: a path in an svg laid over its border
const ringOn = btn => {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path"), svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "ring"); svg.setAttribute("aria-hidden", "true"); svg.append(path); btn.append(svg);
  return path;
};
let backRing = null;
let backBtn = null, backSec = null, backTop = 0;   // backTop: how far the numbers were scrolled when a cell led away
function showBack(id) {
  backSec = id;
  if (!backBtn) {
    backBtn = h("button", { class: "back-btn", type: "button", "aria-label": "Tilbake til statistikken", title: "Tilbake til statistikken" }, "←");
    backBtn.addEventListener("click", () => openStats(backBtn.getBoundingClientRect()));
    backRing = ringOn(backBtn);
    document.body.append(backBtn);
  }
  document.body.classList.add("from-stats");
}
function openStats(from) {
  const site = DATA_SITE, st = site.stats, pt = site.portrait;
  if (!statsEl) {
    const x = h("button", { class: "v-x", type: "button", "aria-label": "Lukk" });
    x.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1 1L13 13M13 1L1 13"/></svg>';
    statsEl = h("div", { class: "stats-view", role: "dialog", "aria-modal": "true", "aria-labelledby": "stats-t", hidden: "", "--vc": pt.tint, "--tint": pt.tint },
      h("div", { class: "v-veil" }),
      h("div", { class: "s-wrap" },
        h("div", { class: "s-box", "--ar": (pt.width / pt.height).toFixed(4) },
          h("img", { class: "v-glow", src: pt.src, alt: "", "aria-hidden": "true" }),
          h("img", { class: "v-img", src: pt.src, alt: pt.alt || "", draggable: "false" })),
        // one table: the name and "I tall" in its head row, then all the numbers
        h("div", { class: "s-panel" },
          h("h2", { id: "stats-t", class: "vh" }, st.label || "I tall"),
          h("div", { class: "s-grids" }, specGrid(st)),
          // the call to action under the table: write to me
          site.contact?.email && h("p", { class: "s-cta" }, h("a", { class: "btn-link", href: `mailto:${site.contact.email}` }, "Ta kontakt")))),
      x);
    const close = () => closeStats();
    x.addEventListener("click", close);
    statsEl.addEventListener("click", ev => {
      if (ev.target.classList.contains("v-veil") || ev.target.classList.contains("s-wrap")) close();
      // a cell that names a section: let the page go there (the link's own click does that) and get out of the way without flying back
      else if (ev.target.closest(".spec-go[href^='#']")) { backTop = statsEl.querySelector(".s-wrap").scrollTop; closeStats(true); showBack(ev.target.closest(".spec-go").getAttribute("href").slice(1)); }
    });
    statsEl.addEventListener("keydown", ev => { if (ev.key === "Escape") { ev.preventDefault(); close(); } });
    document.body.append(statsEl);
  }
  if (statsEl.classList.contains("on")) return;
  document.body.classList.remove("from-stats");
  haptic();
  statsEl.hidden = false;
  const back = !!from;   // coming back by the back arrow: the same view of the numbers as you left
  statsEl.querySelector(".s-wrap").scrollTop = back ? backTop : 0;
  document.body.classList.add("viewing", "stats-open");
  const boxEl = statsEl.querySelector(".s-box"), boxR = boxEl.getBoundingClientRect();
  // from the opening page the picture comes from the portrait; by the back arrow it is simply there
  if (!back) flyFrom(boxEl, statsFig?.querySelector(".pic")?.getBoundingClientRect());
  if (!back) flyValues(boxR);
  requestAnimationFrame(() => statsEl.classList.add("on"));
  statsEl.querySelector(".v-x").focus({ preventScroll: true });
}
// the values come out from around the picture to their places
function flyValues(box) {
  const grids = statsEl.querySelector(".s-grids");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  grids.classList.add("assembling");
  const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
  // where a ray from the middle of the picture towards (x, y) leaves the picture
  const edge = (x, y) => {
    const dx = x - cx, dy = y - cy;
    const t = Math.min(dx ? box.width / 2 / Math.abs(dx) : Infinity, dy ? box.height / 2 / Math.abs(dy) : Infinity);
    return [cx + dx * t, cy + dy * t];
  };
  const cells = [...grids.querySelectorAll("dl > div")];
  let left = cells.length;
  cells.forEach((cell, i) => {
    const r = cell.getBoundingClientRect(), tx = r.left + r.width / 2, ty = r.top + r.height / 2;
    const [ox, oy] = edge(tx, ty);
    const an = cell.animate([
      { transform: `translate(${ox - tx}px,${oy - ty}px) scale(.35)`, opacity: 0 },
      { opacity: 1, offset: .25 },
      { transform: "none", opacity: 1 }],
      { duration: 720, delay: 260 + i * 35, easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards" });
    const done = () => { if (--left === 0) grids.classList.remove("assembling"); };
    an.finished.then(done, done);
  });
}
// a page link to «#statistikk» opens the statistics, as the portrait does
const statsOr = l => {
  const a = h("a", { ...linkAttrs(l.href), class: "btn-link" }, l.label);
  if (l.href === "#statistikk") { a.setAttribute("role", "button"); a.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); openStats(); }); }
  return a;
};
function closeStats(quick) {
  if (!statsEl || !statsEl.classList.contains("on")) return;
  statsEl.classList.remove("on");
  document.body.classList.remove("viewing", "stats-open");
  const r = statsFig?.querySelector(".pic")?.getBoundingClientRect();
  const onScreen = r && r.bottom > 0 && r.top < innerHeight;
  const an = !quick && onScreen && flyFrom(statsEl.querySelector(".s-box"), r, true);
  const done = () => { statsEl.hidden = true; statsEl.getAnimations({ subtree: true }).forEach(a => a.cancel()); if (!quick) statsFig?.focus({ preventScroll: true }); };
  if (an) an.finished.then(done, done); else setTimeout(done, 300);
}
function picture(item, cls = "") {
  const deep = !item.flat && item.glow !== false && item.size !== "s";
  return h("figure", { class: `bleed ${item.width && item.height && item.width <= item.height ? "tall" : "wide"} ${deep ? "deep" : ""} ${item.flat ? "flat" : ""} ${item.cutout ? "cutout" : ""} ${cls}`.trim(), "--tint": item.tint, "--tilt": item.tilt != null ? `${item.tilt}deg` : null, "--jx": item.jx, "--jy": item.jy, "--ar": item.width && item.height ? (item.width / item.height).toFixed(4) : null },
    deep && h("img", { class: "glow", src: item.src, alt: "", "aria-hidden": "true", loading: item.eager ? "eager" : "lazy", decoding: "async" }),
    h("img", { class: "pic", src: item.src, width: item.width, height: item.height, alt: item.alt || "", loading: item.eager ? "eager" : "lazy", decoding: "async" }),
    item.caption && h("figcaption", { class: item.caption.length > 70 ? "long" : null }, item.caption));
}

// a video: the still frame (poster) in the same frame as a picture, and a round play button like the other buttons
// the sound button on a video that plays by itself: a speaker, struck through while it is silent
function snd() {
  const b = h("button", { class: "snd", type: "button", "aria-label": "Slå på lyden" });
  b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path class="off" d="M16 9.5l5 5M21 9.5l-5 5"/><path class="on" d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></svg>`;
  return b;
}
function clip(item, cls = "") {
  const btn = h("button", { class: "play", type: "button", "aria-label": `Spill av${item.alt ? `: ${item.alt}` : " video"}` });
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 6.6v10.8a.6.6 0 0 0 .9.5l8.4-5.4a.6.6 0 0 0 0-1L9.9 6.1a.6.6 0 0 0-.9.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
  return h("figure", { class: `bleed vid ${item.width <= item.height ? "tall" : "wide"} ${item.glow === false || item.size === "s" || item.cutout ? "" : "deep"} ${item.cutout ? "cutout" : ""} ${item.ink ? "ink" : ""} ${item.auto ? "auto" : ""} ${cls}`.trim(), "--tint": item.tint, "--ar": (item.width / item.height).toFixed(4) },
    item.glow !== false && item.size !== "s" && !item.cutout && h("img", { class: "glow", src: item.poster, alt: "", "aria-hidden": "true", loading: "lazy", decoding: "async" }),
    h("video", { class: "pic", src: item.src, poster: item.poster, width: item.width, height: item.height, preload: "none", playsinline: true, "webkit-playsinline": true, "aria-label": item.alt || null }),
    btn,
    item.auto && snd(),
    item.caption && h("figcaption", {}, item.caption));
}

// ---------- the list of sections (the same on the opening page and in the rooms) ----------
function sectionList(sections, cls, home) {
  // text only: the title (or the logo, where there is one) with one line of info under it, always visible.
  // The title is the track for the marker and the place you click to go into the room.
  return h("nav", { class: cls, "aria-label": "Seksjoner" },
    // the little mark on top: home (the opening of this page, or the front page from another page)
    home && h("a", { class: "home-mark", href: home.href, "aria-label": home.label, title: home.label },
      h("img", { src: "media/logo-mark.svg", alt: "", width: 10, height: 6, draggable: "false" }),
      home.name && h("span", { class: "home-name" }, home.name)),
    h("ol", {}, sections.map(s => h("li", {}, h("a", { href: `#${s.id}`, "aria-label": s.navTitle || s.title },
      h("span", { class: `thumb ${s.logo ? "logo" : ""}` },
        s.logo ? h("img", { src: s.logo.src, alt: "", draggable: "false" }) : h("b", { class: s.titleStyle ? `title-${s.titleStyle}` : null }, s.navTitle || s.title),
        h("span", { class: "hm", "aria-hidden": "true" }),
        h("span", { class: "pm", "aria-hidden": "true" })),
      (s.year || s.role) && h("span", { class: "info" }, period(s.year) || s.role))))));
}

// ---------- render ----------
// the wake the diving bell leaves as it sinks: a V pointing down, round at the tip, open at the top
function svgWake() {
  const t = document.createElement("template");
  t.innerHTML = `<svg class="wake" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <path d="M50 96 Q45 96 43 87 L4 2 M50 96 Q55 96 57 87 L96 2" fill="none" vector-effect="non-scaling-stroke"/>
    <path class="w2" d="M50 77 Q46 77 45 70 L18 2 M50 77 Q54 77 55 70 L82 2" fill="none" vector-effect="non-scaling-stroke"/></svg>`;
  return t.content.firstChild;
}
function render(data) {
  // a room marked "hidden" is not ready yet: it shows only with ?utkast in the address
  // a picture without src is waiting for its file: its place and caption are kept in the JSON, but it is left out
  const draft = new URLSearchParams(location.search).has("utkast");
  const site = data.site, sections = data.sections.filter(s => draft || !s.hidden)
    .map(s => ({ ...s, items: s.items.filter(it => !((it.type === "image" || it.type === "video") && !it.src)) }));
  DATA_SITE = site;
  // SVG filters: the water around the diving bell and the glass of the buttons bend what lies under them
  // (browsers that can filter what is behind an element with an SVG filter; others show the rings and a blur only)
  if (!document.getElementById("fx")) document.body.insertAdjacentHTML("afterbegin", `<svg id="fx" width="0" height="0" style="position:absolute" aria-hidden="true">
    <filter id="ripple" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.018 0.022" numOctaves="2" seed="7" result="n">
        <animate attributeName="baseFrequency" dur="7s" values="0.018 0.022;0.024 0.016;0.018 0.022" repeatCount="indefinite"/></feTurbulence>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="22" xChannelSelector="R" yChannelSelector="G"/></filter>
    <filter id="glass" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.008" numOctaves="1" seed="2" result="n"/>
      <feGaussianBlur in="n" stdDeviation="2" result="s"/>
      <feDisplacementMap in="SourceGraphic" in2="s" scale="14" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`);
  // a look at the buttons in "liquid glass": add ?glass to the address (?glass=0 turns it off again)
  try {
    const q = new URLSearchParams(location.search).get("glass");
    if (q !== null) localStorage.setItem("glass", q === "0" ? "" : "1");
    document.documentElement.classList.toggle("glass", !!localStorage.getItem("glass"));
    // real refraction (a backdrop-filter with an SVG filter) works only in Chromium; elsewhere the finder goes plain
    document.documentElement.classList.toggle("refract", !!navigator.userAgentData?.brands?.some(b => /Chromium/.test(b.brand)));
  } catch (e) {}

  const index = sectionList(sections, "index", site.home && { ...site.home, name: site.name });             // fixed on the left on a laptop
  const hero = h("header", { class: "hero", id: "top" },
    sectionList(sections, "index-flow", site.home && { ...site.home, name: site.name }),                    // the same list in the page flow on a phone
    site.gallery
      // a page without an opening text: it opens on a scatter of pictures, each leading to its place in an article
      ? (g => h("div", { class: "hero-col hero-gallery", "--gc": Math.ceil(g.length / (g.length <= 8 ? 2 : 3)) }, g.map(it => {
          // a small title among the pictures, one for each article: it leads to the start of the article
          if (it.type === "title") {
            const s = sections.find(x => x.id === it.sec);
            return s && h("a", { class: "g-title", href: `#${s.id}`, "--jx": it.jx, "--jy": it.jy }, h("b", {}, s.navTitle || s.title));
          }
          const f = picture({ ...it, caption: null, glow: false, eager: true }, `y-${it.y || "middle"}`);
          f.dataset.gotoSec = it.goto.sec; f.dataset.gotoImg = it.goto.img;
          return f;
        })))(galleryWithTitles(site.gallery, sections))
      : h("div", { class: "hero-col" },
    site.stats ? statsPortrait(picture({ ...site.portrait, size: "l", glow: true })) : picture({ ...site.portrait, size: "l", glow: true }),
    h("div", { class: "hero-text" },
      // the name, one word to a line, sized so the widest of them spans the column (see fitName)
      // the title, one line to a line (the name where no title is given), sized so the widest line spans the column
      h("h1", { class: "name" }, ...(site.titleLines || site.name.split(/\s+/)).map(t => h("span", {}, t))),
      !site.titleLines && h("p", { class: "role" }, site.role),
      site.lead && h("h2", { class: "lead" }, site.lead),
      h("div", { class: "intro" }, site.intro.map(t => h("p", {}, t)))),
    // two lines spread across the whole width: the links and e-mail, then phone and company number
    h("div", { class: "hero-contact" },
      // e-mail, phone and company number on one line; the number leads to the company in the register
      h("p", { class: "links row" },
        h("a", { href: `mailto:${site.contact.email}` }, site.contact.email),
        h("a", { href: `tel:${site.contact.phone.replace(/\s/g, "")}` }, site.contact.phone),
        site.contact.org && (site.contact.orgHref
          ? h("a", { ...linkAttrs(site.contact.orgHref), class: "org", "aria-label": `Organisasjonsnummer ${site.contact.org} i Brønnøysundregistrene` }, site.contact.org)
          : h("span", { class: "org" }, site.contact.org))),
      // the page links as buttons at the bottom, one at each side of the column
      site.links?.length && h("p", { class: "btns" }, site.links.map(statsOr),
        // on a phone the first down arrow lies here, in the page, on the same line as the links
        h("button", { class: "nav-btn down round hero-down", type: "button", "data-go": sections[0]?.id || "flow", "aria-label": sections[0] ? `Neste: ${sections[0].navTitle || sections[0].title}` : "Til innholdslista" }, "↓")),
      site.note && h("p", { class: "note" }, site.note))));
  // the name's size is a share of the column's width: measured once in the real font, so the widest line fits exactly
  const fitName = () => {
    const h1 = hero.querySelector("h1.name"); if (!h1) return;
    h1.style.fontSize = "100px";
    const w = Math.max(...[...h1.children].map(s => s.getBoundingClientRect().width));
    h1.style.fontSize = "";
    if (w) h1.style.setProperty("--nk", (100 / w).toFixed(5));
  };
  // on a laptop the text beside the portrait is never taller than the picture: the name gets smaller if need be
  const fitHero = () => {
    const h1 = hero.querySelector("h1.name"), pic = hero.querySelector(".hero-col > .bleed .pic"), end = hero.querySelector(".hero-contact");
    if (!h1 || !pic || !end) return;
    h1.style.fontSize = "";
    if (innerWidth <= 760) return;
    for (let n = 0; n < 8; n++) {
      const over = end.getBoundingClientRect().bottom - pic.getBoundingClientRect().bottom;
      if (over <= 1) break;
      const fs = parseFloat(getComputedStyle(h1).fontSize);
      h1.style.fontSize = `${Math.max(24, fs - over / 2.6).toFixed(1)}px`;
    }
  };
  const fitAll = () => { fitName(); fitHero(); };
  requestAnimationFrame(fitAll);
  document.fonts?.ready.then(fitAll);
  addEventListener("resize", () => requestAnimationFrame(fitHero));

  const rooms = sections.map((s, i) => {
    const ink = s.ink || inkFor(s.color);
    // on a phone the room's first picture stands above the title instead of in the track (not where the room has its own mark)
    // only a lying or square picture goes above the text, never an upright one
    const flatOrSquare = x => x.type === "image" && x.width >= x.height;
    const headIm = !s.mark && !s.still && (s.items.find(x => flatOrSquare(x) && !x.flat) || s.items.find(flatOrSquare));
    const pics = s.items.filter(x => x.type === "image" || x.type === "video");
    const tag = (fig, it) => { fig.dataset.sec = i; fig.dataset.img = pics.indexOf(it); return fig; };   // which picture the viewer opens
    const items = s.items.map(it => it.type === "image"
      ? tag(picture(it, `size-${it.size || "m"} y-${it.y || "middle"}${it === headIm ? " is-head" : ""}${it.lead ? " lead" : ""}`), it)
      : it.type === "video" ? tag(clip(it, `size-${it.size || "m"} y-${it.y || "middle"}`), it)
      : it.type === "specs" ? specs(it)
      : it.type === "article" ? h("div", { class: `txt art y-${it.y || "middle"}` }, artLink(it))
      // a sentence from the text, lifted out and set large: on a wide screen it puts weight on a point in the text
      : it.type === "quote" ? h("blockquote", { class: `txt quote y-${it.y || "middle"}`, "aria-hidden": "true" }, h("p", {}, it.text))
      : h("div", { class: `txt y-${it.y || "middle"}` }, it.heading && h("h3", {}, it.heading), ...[].concat(it.body || []).map(t => h("p", { class: it.ask ? "ask" : null }, t)), linkList(it.links), artList(it.articles)));
    // texts that follow each other run together as one text, broken into as many columns as the height of the
    // screen asks for (see flowCols): one long column on a low screen is too tall, many short ones on a tall screen too low
    const plain = it => it?.type === "text" && !it.articles;
    const laid = [];
    for (let k = 0; k < items.length; k++) {
      if (!(plain(s.items[k]) && plain(s.items[k + 1]))) { laid.push(items[k]); continue; }
      const y = s.items[k].y || "middle", run = [];
      // a new heading, or a text marked "break", starts a text of its own: the room gets its rhythm from them
      while (k < items.length && plain(s.items[k]) && (!run.length || !(s.items[k].heading || s.items[k].break))) { items[k].className = "part"; run.push(items[k++]); }
      k--;
      laid.push(h("div", { class: `txt flow y-${y}` }, run));
    }
    return h("section", { class: s.still ? "sec still" : "sec", id: s.id, "aria-labelledby": `${s.id}-t`, "--c": s.color, "--sink": ink },
      h("div", { class: "stage" },
        h("div", { class: "track" },
          h("header", { class: "head" },
            headIm && tag(picture({ ...headIm, alt: "", caption: null, eager: true }, "head-pic"), headIm),   // with the same shadow and glow as in the track
            s.mark && h("img", { class: "head-mark", src: s.mark.src, alt: "", width: s.mark.width, height: s.mark.height, draggable: "false" }),
            s.logo
              ? h("h2", { id: `${s.id}-t`, class: "logo-title" }, h("img", { src: s.logo.src, alt: s.title, width: s.logo.width, height: s.logo.height, draggable: "false" }))
              : h("h2", { id: `${s.id}-t`, class: s.titleStyle ? `title-${s.titleStyle}` : null }, s.title),
            (s.year || s.role) && h("p", { class: "meta" }, [period(s.year), s.role].filter(Boolean).join(" · ")),
            s.summary && h("p", { class: "sum" }, s.summary),
            s.byline && h("p", { class: "byline" }, s.byline),
            linkList(s.links)),
          // on a phone the byline (or else the line of year and role) stands in its own narrow column beside the header
          h("p", { class: "meta-col", "aria-hidden": "true" }, s.byline || [period(s.year), s.role].filter(Boolean).join(" · ")),
          laid,
          s.finder && h("button", { class: "finder", type: "button", "data-sec": i, "data-img": pics.length, "aria-label": s.finder.caption || s.finder.alt },
            h("span", { class: "ripple", "aria-hidden": "true" }),
            svgWake(),
            h("img", { class: "pic", src: s.finder.src, width: s.finder.width, height: s.finder.height, alt: "", draggable: "false", decoding: "async" }))),
        h("span", { class: "bar", "aria-hidden": "true" })));
  });

  // after the last room: a copy of the opening page; reaching it takes you back to the top, as in bk2lå
  const loop = hero.cloneNode(true);
  loop.removeAttribute("id"); loop.querySelectorAll("[id]").forEach(e => e.removeAttribute("id"));
  loop.setAttribute("aria-hidden", "true"); loop.inert = true; loop.classList.add("loop");

  // the arrows sit in the same fixed layer as the list; their targets follow the room you are in
  const arrows = h("div", { class: "arrows" },
    h("button", { class: "nav-btn up", type: "button", "data-go": "top", "aria-label": "Til forsiden" }, "↑"),
    h("div", { class: "foot" },
      h("button", { class: "nav-btn down", type: "button", "data-go": sections[0]?.id || "loop" }, "")));

  // behind the list: a stronger copy of the room's colour, fading in when the list's labels show
  const indexBg = h("div", { class: "index-bg", "aria-hidden": "true" });
  const listBtn = h("button", { class: "list-btn", type: "button", "aria-controls": "liste", "aria-expanded": "false", "aria-label": "Innhold" }, h("span", { class: "lb-t" }, `1 av ${sections.length}`));
  index.id = "liste";
  app.replaceChildren(indexBg, index, arrows, listBtn, hero, h("main", {}, rooms), loop, h("div", { class: "edge", "aria-hidden": "true" }));
  return { index, indexBg, arrows, listBtn, hero, rooms, loop, sections };
}

// ---------- motion ----------
// a phone on its side: wide enough for the laptop layout, too low for hovering and for going round
const lowWide = matchMedia("(min-width:761px) and (max-height:500px)");
const noLoop = () => innerWidth <= 760 || lowWide.matches;
function start({ index, indexBg, arrows, listBtn, hero, rooms, loop, sections }) {
  const main = rooms[0].parentElement;
  const heroDown = hero.querySelector(".hero-down");
  const upBtn = arrows.querySelector(".up"), downBtn = arrows.querySelector(".down"), count = listBtn.querySelector(".lb-t"), listLabel = count;
  const phone = () => vw <= 760;
  const flow = hero.querySelector(".index-flow");
  let flowTop = 0, flowH = 0, flowLeft = 0;
  // a page with its own way home (the articles): on a phone, in the first room, a round back arrow to the front page
  // stands where the list button is, like the way back to the statistics
  const home = DATA_SITE?.home, homeHref = home?.href && !home.href.startsWith("#") ? home.href : null;
  const homeBtn = homeHref && h("a", { class: "back-btn home-btn", href: homeHref, "aria-label": home.label || "Til forsiden", title: home.label || "Til forsiden" }, "←");
  const homeRing = homeBtn && ringOn(homeBtn);
  if (homeBtn) document.body.append(homeBtn);
  function setArrows(i) {
    const prev = sections[i - 1], next = sections[i + 1];
    upBtn.dataset.go = prev ? prev.id : "top";
    upBtn.setAttribute("aria-label", prev ? `Forrige: ${prev.navTitle || prev.title}` : "Til forsiden");
    // the last room: on a laptop the page goes round to the start; on a phone it has an end, and the arrow
    // turns into a way back to the top
    downBtn.dataset.go = next ? next.id : noLoop() ? "top" : "loop";
    downBtn.textContent = phone() ? (next ? "↓" : "Til toppen ↑") : next ? `${next.navTitle || next.title} ↓` : noLoop() ? "Til toppen ↑" : "Til starten ↓";
    downBtn.classList.toggle("wide", phone() && !next);
    downBtn.classList.toggle("round", downBtn.textContent === "↓");
    downBtn.setAttribute("aria-label", next ? `Neste: ${next.navTitle || next.title}` : phone() ? "Til toppen" : "Til starten");
    count.textContent = `${i + 1} av ${sections.length}`;
  }
  const secs = rooms.map((el, i) => ({
    el, track: el.querySelector(".track"), bar: el.querySelector(".bar"), finder: el.querySelector(".finder"),
    ink: el.style.getPropertyValue("--sink"),
    head: el.querySelector(".head"),
    solidL: 0, endStart: 0,   // where the section colour fades out at the start, and fades in at the end (px in the track)
    prevTarget: null,
    aspect: (() => { const its = sections[i].items, im = sections[i].logo || its.find(x => x.type === "image" && !x.flat) || its.find(x => x.type === "image"); return im ? im.width / im.height : 1.6; })(),
    top: 0, L: 0, travel: 0, shape: null,
    e: 0,            // where the frame stands: share of its travel. Kept when you leave the room.
  }));
  const lists = [index, hero.querySelector(".index-flow")].map(nav => ({
    nav, thumbs: [...nav.querySelectorAll(".thumb")], marks: [...nav.querySelectorAll(".pm")], links: [...nav.querySelectorAll("a:not(.home-mark)")],
  }));
  let vw = 0, vh = 0, G = 24, raf = 0, active = -2, frozen = false, last = 0, lastY = scrollY, hotDown = 0, hotUp = 0, spin = 0, spinDir = 1, load = 0;
  let quietList = false;   // the list was used to go to another room: it keeps away until you scroll on or call it back
  let anim = null, idle = 0;           // the running jump animation; the list's fade timer
  let markFor = -1, markTail = null;
  let loopTop = 1e9;
  // ---------- ?debug in the address: a small window that shows what moves the page (for testing on a phone) ----------
  const DEBUG = /[?&]debug\b/.test(location.search);
  // the log survives a reload (Safari reloads a page that uses too much memory), so the window shows that it happened
  let dbgLines = [], dbgLoads = 0, dbgNav = "";
  if (DEBUG) {
    try {
      dbgLoads = +(sessionStorage.getItem("dbgLoads") || 0) + 1; sessionStorage.setItem("dbgLoads", dbgLoads);
      const old = JSON.parse(sessionStorage.getItem("dbgLines") || "[]");
      if (old.length) dbgLines = [...old.slice(-6), "— ny innlasting —"];
    } catch (e) {}
    dbgNav = performance.getEntriesByType?.("navigation")?.[0]?.type || "";
    addEventListener("pagehide", () => dbg("pagehide"));
    document.addEventListener("visibilitychange", () => dbg(`synlig: ${document.visibilityState}`));
  }
  const dbgBox = DEBUG ? h("pre", { style: "position:fixed;z-index:99;left:4px;top:calc(env(safe-area-inset-top,0px) + 4px);margin:0;padding:6px 8px;max-width:calc(100vw - 8px);font:10px/1.35 ui-monospace,monospace;background:rgba(255,255,255,.92);color:#000;border:1px solid #000;pointer-events:none;white-space:pre-wrap" }) : null;
  if (dbgBox) document.body.append(dbgBox);
  function dbg(msg) {
    if (!DEBUG) return;
    if (msg) {
      dbgLines.push(`${(performance.now() / 1000).toFixed(1)} ${msg}`); if (dbgLines.length > 14) dbgLines.shift();
      try { sessionStorage.setItem("dbgLines", JSON.stringify(dbgLines)); } catch (e) {}
    }
    const H = document.documentElement.scrollHeight;
    const bad = secs.filter(s => s.L && Math.abs(s.el.offsetHeight - Math.round(vh + s.L)) > 2).length;
    const st = document.scrollingElement?.scrollTop, vv = window.visualViewport?.pageTop;
    dbgBox.textContent = `innlasting ${dbgLoads} (${dbgNav})  rom ${active}  vinduet ${innerHeight}  vh ${vh}\n` +
      `y ${Math.round(scrollY)}  scrollTop ${Math.round(st)}  vv ${Math.round(vv)}  maks ${Math.round(H - innerHeight)}\n` +
      `sidehøyde ${H}  seksjoner med feil høyde: ${bad}  bunnmarg ${document.documentElement.style.getPropertyValue("--pb") || "-"}  knapp ${Math.round(listBtn.getBoundingClientRect().top)}\n` + dbgLines.join("\n");
  }                   // where the copy of the opening page starts
  let lastResult = "Ingen rask bevegelse ennå";
  let g = null;                         // the scroll gesture in progress
  let tail = null;                      // after a jump: swallow the rest of the same stream

  const logUpdate = () => {};
  const nf = (n, d = 0) => n.toLocaleString("nb-NO", { minimumFractionDigits: d, maximumFractionDigits: d });



  // ---------- list sizes, as in bk2lå: widths spread by the images' shape, large on the opening page ----------
  const LA = secs.map(s => Math.log(s.aspect)), LMIN = Math.min(...LA), LMAX = Math.max(...LA);
  let big = [], listK = -1;
  function listWidths(minW, maxW, availH) {
    let ws = LA.map(la => (LMAX > LMIN ? minW + (maxW - minW) * (la - LMIN) / (LMAX - LMIN) : (minW + maxW) / 2));
    const gaps = 16 * secs.length, sumH = ws.reduce((a, w, i) => a + w / secs[i].aspect, 0);
    if (sumH + gaps > availH) ws = ws.map(w => w * Math.max(0.3, (availH - gaps) / sumH));
    return ws;
  }
  function sizeList(L, ws) {
    L.thumbs.forEach((t, i) => { t.style.width = `${ws[i]}px`; t.style.height = `${ws[i] / secs[i].aspect}px`; });
  }
  // hover marker in the laptop list: a line where you point; a click goes to that place in the room
  const pick = { i: -1, fx: null };
  lists[0].thumbs.forEach((th, i) => {
    const hm = th.querySelector(".hm");
    th.addEventListener("mousemove", ev => {
      const r = th.getBoundingClientRect();
      pick.i = i; pick.fx = clamp((ev.clientX - r.left) / r.width, 0, 1);
      hm.style.left = `${pick.fx * 100}%`;
    });
    th.addEventListener("mouseleave", () => { pick.i = -1; pick.fx = null; });
  });
  // on a phone: hold a finger on a title and a (slightly bigger) marker shows where in the room you would land;
  // slide along the title to move it, let go to jump there. A quick tap still just opens the room from its start.
  const HOLD_MS = 280;
  let held = null, swallowClick = false;
  for (const L of lists) L.thumbs.forEach((th, i) => {
    const hm = th.querySelector(".hm");
    const place = x => { const r = th.getBoundingClientRect(); held.fx = clamp((x - r.left) / r.width, 0, 1); hm.style.left = `${held.fx * 100}%`; };
    th.addEventListener("touchstart", ev => {
      if (!phone() || ev.touches.length > 1) return;
      const t = ev.touches[0];
      held = { th, i, hm, x0: t.clientX, y0: t.clientY, on: false, fx: 0 };
      held.timer = setTimeout(() => { if (!held || held.th !== th) return; held.on = true; th.classList.add("held"); place(held.x0); haptic(); }, HOLD_MS);
    }, { passive: true });
    th.addEventListener("touchmove", ev => {
      if (!held || held.th !== th) return;
      const t = ev.touches[0];
      if (!held.on) { if (Math.hypot(t.clientX - held.x0, t.clientY - held.y0) > 10) { clearTimeout(held.timer); held = null; } return; }
      ev.preventDefault();             // the list stays still while the marker follows the finger
      place(t.clientX);
    }, { passive: false });
    const end = ev => {
      if (!held || held.th !== th) return;
      clearTimeout(held.timer);
      const me = held; held = null;
      th.classList.remove("held");
      if (!me.on || ev.type === "touchcancel") return;
      ev.preventDefault(); swallowClick = true; setTimeout(() => { swallowClick = false; }, 600);
      const sec = secs[i];
      sec.e = sec.travel ? clamp((me.fx * (sec.travel + vw) - vw / 2) / sec.travel, 0, 1) : 0;
      sec.prevTarget = null;
      document.body.classList.remove("nav-open"); listBtn.setAttribute("aria-expanded", "false");
      go(sec.el.id);
    };
    th.addEventListener("touchend", end);
    th.addEventListener("touchcancel", end);
    th.addEventListener("contextmenu", ev => { if (phone()) ev.preventDefault(); });
  });

  // the screen height everything is measured in: the small viewport (100svh), which stays the same when Safari
  // shows or hides its toolbars. innerHeight changes then, and with it the length of every room: the page would
  // grow or shrink by a thousand pixels under the finger and throw you somewhere else.
  const vhProbe = h("div", { "aria-hidden": "true", style: "position:fixed;top:0;left:0;width:0;height:100svh;visibility:hidden;pointer-events:none" });
  document.body.append(vhProbe);
  const screenH = () => vhProbe.offsetHeight || window.innerHeight;
  const lvhProbe = h("div", { "aria-hidden": "true", style: "position:fixed;top:0;left:0;width:0;height:100lvh;visibility:hidden;pointer-events:none" });
  document.body.append(lvhProbe);
  // the safe areas: its height is the bottom one now, its width the top one (a phone with a notch or an island has a home bar too)
  const safeProbe = h("div", { "aria-hidden": "true", style: "position:fixed;top:0;left:0;width:env(safe-area-inset-top,0px);height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none" });
  document.body.append(safeProbe);
  // on a phone the text and pictures in a room end about a centimetre above the buttons at the bottom, measured
  // with Safari's toolbar hidden (the room is then the whole screen, 100lvh). The buttons are fixed to the bottom
  // of the window, so their distance from it is the same whether the toolbar is out or not.
  const CLEAR = 38;
  function fitBottom() {
    const R = document.documentElement.style;
    vw = document.documentElement.clientWidth;   // know the width before deciding whether this is a phone
    if (!phone()) { R.removeProperty("--pb"); R.removeProperty("--avail"); document.querySelectorAll(".stage .track > .txt:not(.flow)").forEach(t => { t.style.width = ""; }); return; }
    // Safari gives the phone's bottom safe area (the strip of the home bar, about 34 px) only while its toolbar is
    // hidden: the buttons stand as if that strip were always there (--safe-b, set once for each way the phone is
    // held), so they keep their place and the rooms their size
    const safe = safeProbe.getBoundingClientRect(), safeB = safe.height, notch = safe.width > 0;
    R.setProperty("--safe-b", `${notch ? Math.max(safeB, 34) : safeB}px`);
    const st = document.querySelector(".stage"), tr = st && st.querySelector(".track");
    const b = listBtn.getBoundingClientRect();
    if (!tr || !b.height) return;
    // the top of the buttons, from the bottom of the window
    const fromBottom = window.innerHeight - listBtn.getBoundingClientRect().top;
    const pb = Math.max(0, Math.round(fromBottom + CLEAR)), limit = st.offsetHeight - pb;
    const pt = parseFloat(getComputedStyle(tr).paddingTop) || 0;
    R.setProperty("--pb", `${pb}px`);
    R.setProperty("--avail", `${Math.max(120, Math.round(limit - pt - 16))}px`);
    // a text too tall for the room on a small phone gets wider, so it takes fewer lines
    const room = limit - pt;
    for (const t of document.querySelectorAll(".stage .track > .txt:not(.flow)")) {
      t.style.width = "";
      // on its side a text column never takes more than half the screen
      for (const w of innerWidth > innerHeight ? [42, 50] : [76, 84]) { if (t.offsetHeight <= room) break; t.style.width = `${w}vw`; }
    }
  }
  let listShift = 0;   // how far the list has moved in from its place (a phone on its side)
  // a text that runs on: as many columns, side by side, as it takes to keep it inside the room's height
  function flowCols() {
    for (const f of document.querySelectorAll(".stage .track > .txt.flow")) {
      const tr = f.parentElement, cs = getComputedStyle(tr);
      Object.assign(f.style, { columnCount: "", columnGap: "", columnFill: "", width: "", height: "", alignSelf: "" });
      const w = f.offsetWidth, gap = parseFloat(cs.columnGap) || 24;
      // never more than the screen's small height (Safari's toolbar out) allows, so it stays on the screen either way
      const pt = parseFloat(cs.paddingTop), pb = parseFloat(cs.paddingBottom);
      let avail = Math.floor(Math.min(tr.clientHeight, screenH()) - pt - pb);
      // a phone held upright: made for the screen with Safari's toolbar away (the room is then the whole screen) and
      // ending above the buttons; with the toolbar out it still ends above the toolbar, over the buttons
      if (phone()) avail = Math.floor(Math.min(tr.clientHeight - pb, screenH() - 8) - pt);
      // a phone on its side: the text ends above the buttons at the foot of the screen
      const lb = listBtn.getBoundingClientRect();
      // (measured on the whole screen, with Safari's toolbar away, as it is while one reads: the room is that high on its side)
      // the buttons' room is taken from their style, not from where they stand, so it does not change while Safari's toolbar moves
      if (lowWide.matches && lb.height) avail = Math.floor(Math.min(tr.clientHeight, lvhProbe.offsetHeight || innerHeight) - (lb.height + (parseFloat(getComputedStyle(listBtn).bottom) || 0)) - pt - 12);
      if (!w || avail <= 0 || f.offsetHeight <= avail) continue;
      // each column filled from the top to the foot of the room before the text goes on in the next
      Object.assign(f.style, { height: `${avail}px`, alignSelf: "flex-start", columnFill: "auto", columnGap: `${gap}px`, columnCount: 1 });
      // as many columns as the text takes: counted from where its lines really stand (Safari does not count the columns
      // that run over the box in its scroll width), and the box made that wide so what follows stands after it
      const rg = document.createRange(); rg.selectNodeContents(f);
      const ends = () => Math.max(...[...rg.getClientRects()].map(r => r.right));
      for (let n = 2; n <= 16; n++) {
        Object.assign(f.style, { columnCount: n, width: `${Math.round(n * w + (n - 1) * gap)}px` });
        if (ends() <= f.getBoundingClientRect().right + 1) break;
      }
    }
  }
  // a picture is never cut further than to a square from its own shape: a lying one may lose at most its sides down
  // to a square, an upright one at most its top and bottom. The picture above the title on a phone can only shrink
  // by being cut into a thinner strip; when it would have to, it stands beside the title in the room instead.
  function fitHeads() {
    secs.forEach((s, i) => {
      s.el.classList.remove("no-head");
      const hp = s.el.querySelector(".head-pic");
      if (!hp) return;
      Object.assign(hp.style, { width: "", height: "", flex: "", alignSelf: "" });
      if (!phone()) return;
      const ar = parseFloat(getComputedStyle(hp).getPropertyValue("--ar")) || 1.5, w = hp.offsetWidth;
      if (hp.offsetHeight >= Math.min(w / ar, w) - 1) return;
      // a room marked picAbove keeps its picture above the title: smaller, in its own shape, in line with the title
      if (sections[i].picAbove) { const hh = hp.offsetHeight; Object.assign(hp.style, { height: `${hh}px`, width: `${Math.round(hh * ar)}px`, flex: "none", alignSelf: "flex-start" }); }
      else s.el.classList.add("no-head");
    });
  }
  let measuredW = 0, measuredH = 0;   // the window the page was last measured in
  function measure() {
    measuredW = innerWidth; measuredH = innerHeight;
    fitBottom();
    fitHeads();
    flowCols();
    // on a wide screen the list stands at the left, the middle of the height: it is made smaller if the screen is
    // too low for it (a phone on its side)
    // on a wide screen the list stands at the left. On a low screen (a phone on its side) it moves in, to the
    // right of the arrow at the top and the room number at the bottom, so it has the whole height; and is made
    // smaller if it still does not fit
    index.style.setProperty("--ls", "1"); index.style.top = ""; index.style.left = ""; listShift = 0;
    if (innerWidth > 760) {
      // measured on the small screen height (svh), not the window: Safari's toolbar coming and going changes the window,
      // and a list that changed size with it moved every room and the length of the page
      const ih = index.offsetHeight, sh = screenH(), lowScreen = sh <= 500;
      if (lowScreen) {
        const ub = upBtn.getBoundingClientRect(), lb = listBtn.getBoundingClientRect(), x0 = index.getBoundingClientRect().left;
        const left = Math.round(Math.max(ub.right, lb.width ? lb.right : 0) + 14);
        index.style.left = `${left}px`; listShift = left - x0;
      }
      const room = sh - (lowScreen ? 24 : 120);
      if (ih > room) { index.style.setProperty("--ls", (room / ih).toFixed(3)); if (lowScreen) index.style.top = `${Math.round(sh / 2)}px`; }
    } else index.style.removeProperty("--ls");
    vw = document.documentElement.clientWidth;
    vh = screenH();
    G = Math.max(16, vw * 0.05);
    for (const s of secs) {
      s.travel = Math.max(0, s.track.scrollWidth - vw);
      s.shape = section(s.travel, vh);                    // ramps are measured in screen heights
      s.L = s.shape.length;
      s.el.style.height = `${vh + s.L}px`;
      // the finder hangs at a random place in the room (new each visit to the page) and is in the middle of the
      // screen, both ways, when the room stands at that place
      if (s.finder) {
        // it falls straight down the screen, so it keeps to a strip of the room where no picture stands
        s.fr ??= Math.random();
        s.fw = s.finder.offsetWidth; s.fh = s.finder.offsetHeight;
        const pad = 24, lo = 0.12 * s.travel + vw / 2 - s.fw / 2, hi = 0.9 * s.travel + vw / 2 - s.fw / 2;
        const busy = [...s.track.children].filter(c => c.matches("figure, .head, .txt") && c.offsetWidth)   // clear of pictures and text
          .map(c => [c.offsetLeft - pad - s.fw, c.offsetLeft + c.offsetWidth + pad]).sort((a, b) => a[0] - b[0]);
        const free = []; let x = lo;
        for (const [a, b] of busy) { if (a > x) free.push([x, Math.min(a, hi)]); x = Math.max(x, b); if (x >= hi) break; }
        if (x < hi) free.push([x, hi]);
        const room = free.filter(([a, b]) => b > a), total = room.reduce((t, [a, b]) => t + b - a, 0);
        let left = lo + s.fr * (hi - lo);
        if (total > 0) { let k = s.fr * total; for (const [a, b] of room) { if (k <= b - a) { left = a + k; break; } k -= b - a; } }
        s.fe = s.travel ? clamp((left + s.fw / 2 - vw / 2) / s.travel, 0, 1) : 0;
        s.finder.style.left = `${left.toFixed(1)}px`;
        s.fu = s.L ? s.shape.uAtProgress(s.fe) * s.L : 0;
      }
    }
    loopTop = noLoop() ? 1e9 : loop.offsetTop;   // no going round on a phone: the copy is hidden there
    // a caption too near the top of the screen goes under its picture (if there is room for it there)
    for (const s of secs) {
      const sr = s.track.parentElement.getBoundingClientRect();   // the stage
      for (const f of s.track.querySelectorAll(":scope > figure")) {
        const c = f.querySelector("figcaption"), pic = f.querySelector(".pic"); if (!c || !pic) continue;
        // measured in its plain place: a caption still beside its picture (narrower) or under it gave another height,
        // and the next measuring came to the other answer, back and forth for ever (Safari on its side: the page jumped)
        f.classList.remove("cap-below", "cap-side"); f.style.height = "";
        const r = pic.getBoundingClientRect(), top = r.top - sr.top, bottom = sr.bottom - r.bottom, ch = c.offsetHeight;
        f.classList.remove("cap-lead"); if (f.classList.contains("lead") && phone()) { f.classList.add("cap-lead"); continue; }   // the picture first in the room: its caption to the right of its top, above the title
        if (top >= ch + 10 + 60) continue;                       // room enough above
        // a phone on its side: no room above or below, the caption stands beside the picture, at its foot
        if (lowWide.matches && bottom < ch + 18 + 60) { f.classList.add("cap-side"); continue; }
        f.classList.add("cap-below");
        // no room under it either (a low screen): the picture gives up a little of its height for the caption
        const short = ch + 18 + 60 - bottom;
        if (short > 0 && f.offsetHeight - short > f.offsetHeight * .6) f.style.height = `${Math.round(f.offsetHeight - short)}px`;
      }
    }
    if (flow) { flow.style.transform = ""; const r = flow.getBoundingClientRect(); flowTop = r.top + scrollY; flowH = r.height; flowLeft = r.left; }
    if (active >= 0) setArrows(active);
    for (const s of secs) {
      s.top = s.el.offsetTop;
      s.prevTarget = null;                                // sizes changed: no jump in the frame
      const last = s.track.lastElementChild;
      s.solidL = s.head.offsetLeft + s.head.offsetWidth + 48;
      s.endStart = last.offsetLeft + last.offsetWidth + 48;
      s.track.style.setProperty("--solidL", `${s.solidL}px`);
      s.track.style.setProperty("--endStart", `${s.endStart}px`);
    }
    document.documentElement.style.setProperty("--list-w", `${Math.round((index.offsetWidth || 180) * (parseFloat(index.style.getPropertyValue("--ls")) || 1) + listShift)}px`);   // content starts clear of the list
    dbg(`måler: vh ${vh}, sidehøyde ${document.documentElement.scrollHeight}`);
    listK = -1;
    frame(performance.now());
  }

  // A room's frame follows the scroll only while you are inside it. Everywhere else, and during a jump,
  // it stays where it was, so a room you jump away from slides out as it looked.
  // the room in focus: the one covering the middle of the screen
  const now0 = (y, i) => { const s = secs[i]; return y + vh / 2 >= s.top && y + vh / 2 < s.top + vh + s.L ? i : -1; };
  function frame(t) {
    raf = 0;
    const dt = last ? Math.min(64, t - last) : 16; last = t;
    const y = scrollY, yPrev = lastY;
    let moving = false, now = -1;
    // landing in a room by scrolling: its picture strip has just come to rest at the top of the screen
    if (!frozen && !anim && yPrev !== y) for (const s of secs) {
      const end = s.top + (s.L || 0);
      if ((yPrev < s.top && y >= s.top) || (yPrev > end && y <= end)) { haptic("land"); break; }
    }
    secs.forEach((s, i) => {
      // The frame always stands where the scroll position says, worked out afresh every frame: no remembered
      // offset that could drift. Only during a jump does it stay put, and a jump lands exactly where the
      // frame stands (landing()), so nothing moves when the jump ends. Rooms out of sight keep their place.
      const seen = s.L > 0 && y + vh > s.top && y < s.top + vh + s.L;
      if (seen && !frozen) s.e = s.shape.progressAt(clamp((y - s.top) / s.L, 0, 1));
      if (y + vh > s.top && y < s.top + vh + s.L) {
        s.track.style.transform = `translate3d(${(-s.e * s.travel).toFixed(1)}px,0,0)`;
        // it sinks as fast as you scroll: one pixel down the screen for every pixel scrolled
        if (s.finder) s.finder.style.transform = `translate3d(0,${((vh - s.fh) / 2 + (y - s.top - s.fu)).toFixed(1)}px,0)`;
      }
      // the line above a room fades in while the room slides in, and is there once it has arrived
      const enter = clamp((y + vh - s.top) / (vh * 0.9), 0, 1), en = enter * enter * (3 - 2 * enter);
      const line = en.toFixed(2);
      if (line !== s.line) { s.line = line; s.el.style.setProperty("--line", line); s.el.style.setProperty("--enter", line); }
      // rooms well away from the screen are not drawn at all
      const far = y + 2 * vh < s.top || y > s.top + s.L + 2 * vh;
      if (far !== s.far) { s.far = far; s.el.classList.toggle("far", far); }
      const dim = i !== now0(y, i);
      if (dim !== s.dim) { s.dim = dim; s.el.classList.toggle("dim", dim); }
      if (y + vh / 2 >= s.top && y + vh / 2 < s.top + vh + s.L) now = i;
    });
    if (now !== active) {
      active = now;
      for (const L of lists) {
        L.links.forEach((a, i) => { a.setAttribute("aria-current", i === now ? "true" : "false"); a.closest("li")?.classList.toggle("cur", i === now); });   // a class as well: Safari does not always notice the attribute behind :has()
        L.marks.forEach((m, i) => (m.hidden = i !== now));
      }
      if (now < 0) listLabel.textContent = `1 av ${sections.length}`;   // the button always counts; before the rooms it points at the first
      if (now >= 0) { setArrows(now); document.documentElement.style.setProperty("--mark", secs[now].el.style.getPropertyValue("--c")); }
      document.body.classList.toggle("in-rooms", now >= 0);
    }
    // the marker on the current thumbnail, as in bk2lå: its leading edge is where the frame is; the tail trails
    // behind (up to 5 mm) and catches up when you stop, so it only ever stretches in the direction you scroll
    if (now >= 0) {
      if (markFor !== now) { markFor = now; markTail = null; }
      const step = Math.min(1, dt / 16);
      for (const L of lists) {
        const tw = L.thumbs[now].offsetWidth; if (!tw) continue;
        const lead = secs[now].e * tw;
        let tail = L.tail ?? lead;
        if (L.lastLead == null || markTail === null) tail = lead;
        const moved = lead - (L.lastLead ?? lead); L.lastLead = lead;
        if (moved > 0) tail = Math.max(Math.min(tail, lead), lead - 19);        // moving right: tail stays left
        else if (moved < 0) tail = Math.min(Math.max(tail, lead), lead + 19);   // moving left: tail stays right
        tail += (lead - tail) * (1 - Math.pow(0.82, step));                     // and catches up smoothly
        if (Math.abs(tail - lead) < 0.3) tail = lead; else moving = true;
        L.tail = tail;
        const left = Math.min(lead, tail) - 1, w = Math.abs(lead - tail) + 2;
        L.marks[now].style.setProperty("--px", `${left.toFixed(2)}px`);
        L.marks[now].style.setProperty("--pw", `${w.toFixed(2)}px`);
      }
      markTail = 0;
    }
    // the down arrow appears once you have scrolled a screen width into the room
    downBtn.classList.toggle("early", now >= 0 && y - secs[now].top < vw && !anim);
    // reached from the statistics: the back arrow is the way out, so the up arrow keeps away at the start of the room too
    upBtn.classList.toggle("early", document.body.classList.contains("from-stats") && (anim || (now >= 0 && y - secs[now].top < vw)));
    // on a phone the down arrow is there from the start: first to the list, then on into the first room
    const heroArrow = phone() && now < 0 && secs.length && y < secs[0].top;
    // while the arrow in the page is on the screen, the fixed one waits; it fades in once that one has gone
    const hd = heroDown && phone() && heroDown.getBoundingClientRect();
    arrows.classList.toggle("hero-arrow", !!hd && hd.bottom > 0 && hd.top < vh);
    if (heroArrow) {
      downBtn.dataset.go = sections[0].id;   // straight on to the first room
      downBtn.textContent = "↓";
      downBtn.classList.add("round");
      downBtn.setAttribute("aria-label", `Neste: ${sections[0].navTitle || sections[0].title}`);
    }
    arrows.classList.toggle("hero", !!heroArrow);
    arrows.classList.toggle("on", now >= 0 || !!heroArrow);
    if (now >= 0) { indexBg.style.setProperty("--c", secs[now].el.style.getPropertyValue("--c")); index.classList.add("in-room"); }
    else index.classList.remove("in-room");
    // at the start of a room the list shows; scrolling further in, it fades out of the way (a quick move of the
    // mouse over there brings it back); on the opening page and at the contact it stays
    if (DEBUG) dbg();
    if (scrolled && !phone()) {
      scrolled = false;
      // two steps: first only the room you are in stays in the list (the others fade), then the whole list goes
      if (quietList && !anim && !listHere(y, now)) quietList = false;   // once you have scrolled on from where you landed, as usual
      if (quietList) clearTimeout(idle);   // held as it is: the entry while jumping, faded once landed
      else if (listHere(y, now)) { showList(); index.classList.toggle("focus", now >= 0 && !!secs[now] && y - secs[now].top >= vh * 0.2); }
      else if (!index.matches(":hover, :focus-within")) { clearTimeout(idle); index.classList.add("faded"); }
    }
    // the section colour is strong only at the very edge, so the navigation stays dark
    if (phone()) foldList(now); else listBtn.classList.toggle("on", now >= 0);
    const homeOn = !!homeBtn && (phone() || lowWide.matches) && now < 0;   // on the opening page; in the rooms the list button
    if (homeOn !== document.body.classList.contains("home-back")) document.body.classList.toggle("home-back", homeOn);
    // the way back to the statistics holds only in the section a cell of them led to; elsewhere the list button is back
    if (backSec && document.body.classList.contains("from-stats") && !document.body.classList.contains("viewing") && !anim && sections[now]?.id !== backSec) { document.body.classList.remove("from-stats"); backSec = null; }
    logUpdate(y, now);
    // the arrow in the direction you scroll gets a thicker outline when you scroll nearly fast enough to jump
    const v = anim ? 0 : (y - lastY) / dt;
    // phone: a short thicker stretch of the list button's outline runs round it while the page moves, as if loading;
    // the back arrow to the statistics has it too, on every screen. Clockwise going on, anticlockwise going back
    const backOn = backRing && document.body.classList.contains("from-stats");
    const ringed = phone() || lowWide.matches;   // the list button has its live outline on a phone, also on its side
    if (ringed || backOn) {
      const d = y - lastY, dy = Math.abs(d);
      if (dy > 0.5) spinDir = Math.sign(d);
      spin = (((spin + d * 0.2 + (load > 0.02 ? spinDir * dt * 0.03 : 0)) % 360) + 360) % 360;   // slow and calm
      load = dy > 0.5 ? Math.min(1, load + dt / 120) : load * Math.pow(0.9, dt / 16);
      if (load < 0.01) load = 0; else moving = true;
      if (ringed) drawRing(listBtn, ringPath, spin / 360, load);
      if (backRing) drawRing(backBtn, backRing, spin / 360, backOn ? load : 0);
      if (homeRing) drawRing(homeBtn, homeRing, spin / 360, document.body.classList.contains("home-back") ? load : 0);
    }
    lastY = y;
    const heat = (h0, want) => { const h1 = want > h0 ? h0 + (want - h0) * 0.5 : h0 * Math.pow(0.9, dt / 16); return h1 < 0.01 ? 0 : h1; };
    // nothing below 80 % of the jump speed, so ordinary scrolling leaves the arrows alone; full at the jump speed
    const ramp = (speed, limit) => Math.min(1, Math.max(0, (speed / limit - 0.8) / 0.2));
    hotDown = heat(hotDown, ramp(Math.max(0, v), PROFILE.jumpDown));
    hotUp = heat(hotUp, ramp(Math.max(0, -v), PROFILE.jumpUp));
    if (hotDown || hotUp) moving = true;
    downBtn.style.setProperty("--hot", hotDown.toFixed(3));
    upBtn.style.setProperty("--hot", hotUp.toFixed(3));
    if (moving) raf = requestAnimationFrame(frame); else last = 0;
  }
  // the stretch is drawn as one shape whose thickness swells in the middle and narrows to the outline at both ends
  const ringPath = ringOn(listBtn);
  function drawRing(btn, ringPath, f, k) {
    if (k <= 0) { ringPath.removeAttribute("d"); return; }
    const W = btn.offsetWidth - 1, H = btn.offsetHeight - 1, r = H / 2, a0 = W - 2 * r, P = 2 * a0 + 2 * Math.PI * r;
    // a point on the outline (the middle of the 1 px border) and its outward normal, at distance s along it
    const at = s => {
      s = ((s % P) + P) % P;
      if (s < a0) return [r + s, 0, 0, -1];
      s -= a0;
      if (s < Math.PI * r) { const t = -Math.PI / 2 + s / r; return [W - r + r * Math.cos(t), r + r * Math.sin(t), Math.cos(t), Math.sin(t)]; }
      s -= Math.PI * r;
      if (s < a0) return [W - r - s, H, 0, 1];
      s -= a0;
      const t = Math.PI / 2 + s / r; return [r + r * Math.cos(t), r + r * Math.sin(t), Math.cos(t), Math.sin(t)];
    };
    const L = Math.min(P * 0.3, 70), N = 36, max = 1 + 1.8 * k, s0 = f * P - L / 2, out = [], inn = [];
    for (let j = 0; j <= N; j++) {
      const u = j / N, w = (1 + (max - 1) * Math.sin(Math.PI * u) ** 2) / 2, [x, y, nx, ny] = at(s0 + u * L);
      out.push(`${(x + .5 + nx * w).toFixed(2)},${(y + .5 + ny * w).toFixed(2)}`);
      inn.push(`${(x + .5 - nx * w).toFixed(2)},${(y + .5 - ny * w).toFixed(2)}`);
    }
    ringPath.setAttribute("d", `M${out.join("L")}L${inn.reverse().join("L")}Z`);
  }
  // every scroll the page makes goes through here: never to a position that is not a number (the browser would
  // take it as 0, the top) and never outside the page
  const maxY = () => Math.max(0, document.documentElement.scrollHeight - innerHeight);
  function setY(y, why) {
    if (!Number.isFinite(y)) { dbg(`ugyldig mål (${y}) fra ${why}`); return; }
    const c = clamp(y, 0, maxY());
    if (DEBUG && why !== "hopp-animasjon" && Math.abs(c - scrollY) > 400) dbg(`${why}: ${Math.round(scrollY)}→${Math.round(c)}`);
    scrollTo(0, c);
  }
  function addY(d, why) {
    if (!Number.isFinite(d)) { dbg(`ugyldig steg (${d}) fra ${why}`); return; }
    if (DEBUG && Math.abs(d) > 400) dbg(`${why}: +${Math.round(d)}`);
    scrollBy(0, d);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  let scrolled = false;
  let syncing = false;
  // reaching the copy of the opening page: continue from the real one at the top. With a finger this waits until
  // the page has come to rest: Safari carries on its own glide from where it was if the page moves under it,
  // and would throw you back and forth between the top and the bottom.
  const coarse = matchMedia("(pointer: coarse)").matches;
  let touching = 0, settleT = 0;
  const wrap = () => {
    if (scrollY < loopTop - 1) return;
    if (anim) { anim = null; frozen = false; arrows.classList.remove("jumping"); clearWaiting(); }
    tail = null; stopCoast(); dbg(`wrap ${Math.round(scrollY)}→${Math.round(scrollY - loopTop)}`);
    syncing = true; setY(scrollY - loopTop, "sløyfe");
  };
  const settle = () => { clearTimeout(settleT); settleT = setTimeout(() => { if (!touching) wrap(); }, 180); };
  addEventListener("touchstart", ev => { touching = ev.touches.length; }, { passive: true, capture: true });
  addEventListener("touchend", ev => { touching = ev.touches.length; if (!touching) settle(); }, { passive: true, capture: true });
  addEventListener("touchcancel", ev => { touching = ev.touches.length; if (!touching) settle(); }, { passive: true, capture: true });
  let dbgY = scrollY;
  addEventListener("scroll", () => {
    if (DEBUG && Math.abs(scrollY - dbgY) > 250) dbg(`hopp ${Math.round(dbgY)}→${Math.round(scrollY)}${drag ? " (under dra)" : coastRaf ? " (under gli)" : anim ? " (under hopp)" : ""}`);
    if (DEBUG && (!Number.isFinite(scrollY) || scrollY < -80 || scrollY > maxY() + 80)) dbg(`utenfor siden: y ${scrollY}, maks ${maxY()}`);
    dbgY = scrollY;
    if (scrollY >= loopTop - 1) { if (coarse) settle(); else wrap(); }
    if (syncing) { syncing = false; lastY = scrollY; kick(); return; }
    scrolled = true; kick();
  }, { passive: true });
  let rt = 0;
  addEventListener("resize", () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      // measured afresh on every change of size; the heights only change when the width or the small screen
      // height changes (turning the phone, a new window), not when Safari's toolbar comes or goes
      const i = active, s = secs[i], u = s && s.L ? clamp((scrollY - s.top) / s.L, 0, 1) : null, y0 = scrollY;
      const w0 = vw, h0 = vh;
      // a phone or a tablet: only turning it measures the page afresh. Safari's toolbar coming or going changes the
      // window's height, but the pictures, the text and the place on the page stay as they are (made for the toolbar away)
      if (coarse && innerWidth === measuredW) { dbg(`verktøylinje ${innerWidth}x${innerHeight}, sidehøyde ${document.documentElement.scrollHeight}`); kick(); return; }
      measure();
      dbg(`resize ${innerWidth}x${innerHeight} vh ${h0}→${vh}`);
      if (s && (vw !== w0 || vh !== h0) && !touching) { syncing = true; setY(s.top + (u != null ? u * s.L : Math.max(0, y0 - s.top)), "behold plass"); }
    }, 100);
  });
  // (on a phone not when only the window's height has changed: that is Safari's toolbar, see the resize above)
  const trackObserver = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { if (!(coarse && innerWidth === measuredW && innerHeight !== measuredH)) measure(); }, 50); });
  secs.forEach(s => trackObserver.observe(s.track));
  trackObserver.observe(hero); trackObserver.observe(main);   // anything above a room changing size moves the rooms
  const glowIO = new IntersectionObserver(es => es.forEach(e => e.target.style.setProperty("--vis", (e.intersectionRatio).toFixed(2))),
    { threshold: [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1] });
  rooms.forEach(r => r.querySelectorAll(".bleed.deep").forEach(f => glowIO.observe(f)));
  // the blurred glow is costly to draw: it exists only for pictures on or near the screen
  const litIO = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle("lit", e.isIntersecting)),
    { rootMargin: "25% 50% 25% 50%" });
  document.querySelectorAll(".bleed.deep").forEach(f => litIO.observe(f));
  document.fonts?.ready.then(measure);
  measure();

  // ---------- inside the rooms the list fades when you scroll, and after 5 s; a quick mouse movement brings it back ----------
  // where the list stays: outside the rooms, and in the first stretch of each room
  // on a wide screen the list stays at the start of a room until the room's first text has nearly reached it
  const listRight = () => Math.max(0, ...[...index.querySelectorAll(index.classList.contains("focus") ? 'a[aria-current="true"] > *' : "a")].map(a => a.getBoundingClientRect().right));
  const listHere = (y, now) => now < 0 || !secs[now] || y - secs[now].top < vh * 0.2 ||
    (!phone() && (() => { const hd = secs[now].el.querySelector(".head"); return !!hd && hd.getBoundingClientRect().left > listRight() + 24; })());
  function showList() {
    if (phone()) return;
    index.classList.remove("faded");
    if (!scrolled) index.classList.remove("focus");
    clearTimeout(idle);
    idle = setTimeout(() => { if (!listHere(scrollY, active) && !index.matches(":hover, :focus-within")) index.classList.add("faded"); }, 5000);
  }
  // a click or a drag in a room hides the list; while hidden, what lies under it can be clicked
  main.addEventListener("pointerdown", ev => { if (!phone() && ev.target.closest(".stage") && !ev.target.closest("a, button")) { clearTimeout(idle); index.classList.add("faded"); } });
  // a quick mouse movement in the list's area brings it back
  let mvx = 0, mvy = 0, mT = 0;
  addEventListener("mousemove", ev => {
    const dt = ev.timeStamp - mT; mT = ev.timeStamp;
    const v = dt > 0 && dt < 100 ? Math.hypot(ev.movementX, ev.movementY) / dt : 0;
    if (!index.classList.contains("faded") || v < 1.2 || drag) return;
    const r = index.getBoundingClientRect();
    if (ev.clientX < r.right + 80 && ev.clientY > r.top - 80 && ev.clientY < r.bottom + 80) { quietList = false; showList(); }
  });
  // the button bottom left: on a phone it opens the list from the side; on a laptop it brings the list back
  listBtn.addEventListener("click", () => {
    if (phone()) {
      const open = !document.body.classList.contains("nav-open");
      // the list grows out of the button and shrinks back into it
      const r = listBtn.getBoundingClientRect();
      index.style.setProperty("--ox", `${Math.round(r.left + r.width / 2)}px`);
      index.style.setProperty("--oy", `${Math.round(r.top + r.height / 2)}px`);
      const ox = r.left + r.width / 2, oy = r.top + r.height / 2, ir = index.getBoundingClientRect();
      index.style.setProperty("--or", `${Math.ceil(Math.hypot(Math.max(ox - ir.left, ir.right - ox), Math.max(oy - ir.top, ir.bottom - oy)) + 60)}px`);
      index.querySelectorAll("li").forEach((li, n) => li.style.setProperty("--i", n));
      document.body.classList.toggle("nav-open", open); listBtn.setAttribute("aria-expanded", open);
    } else if (lowWide.matches && !index.classList.contains("faded")) {
      // on its side the button also closes the list again
      clearTimeout(idle); index.classList.add("faded"); index.classList.remove("focus");
    } else { quietList = false; showList(); }
  });
  // on a phone the list opens as a circle with soft edges growing out of the button, and closes back into it.
  // Driven frame by frame from here, whatever closes or opens the list (it follows body.nav-open).
  let maskAnim = 0, maskR = 0;
  function runMask(open) {
    cancelAnimationFrame(maskAnim);
    const R = parseFloat(index.style.getPropertyValue("--or")) || Math.hypot(vw, vh) + 60;
    const r0 = maskR, r1 = open ? R : 0, ms = reduceMotion ? 0 : open ? 750 : 700, t0 = performance.now();
    const curve = open ? (t => 1 - Math.pow(1 - t, 3)) : ease;
    index.classList.remove("full"); index.classList.add("shown");
    // while it moves the list is not a scrolling box: Safari on the iPhone draws a scrolling box in a layer of its
    // own and leaves out the mask (and the clip-path before it) there, so the list just appeared
    index.style.overflow = "hidden";
    const step = now => {
      const t = ms ? Math.min(1, (now - t0) / ms) : 1;
      maskR = r0 + (r1 - r0) * curve(t);
      // the mask is written out in full each frame (Safari did not redraw it when only a variable in it changed),
      // and the list fades in at the same time, so it moves even where the mask is not drawn
      const ox = index.style.getPropertyValue("--ox") || "48px", oy = index.style.getPropertyValue("--oy") || "100%";
      const m = `radial-gradient(circle at ${ox} ${oy},#000 ${Math.max(0, maskR - 60).toFixed(1)}px,transparent ${maskR.toFixed(1)}px)`;
      index.style.webkitMaskImage = m; index.style.maskImage = m;
      index.style.opacity = Math.min(1, maskR / Math.max(1, R * .35)).toFixed(3);
      if (t < 1) { maskAnim = requestAnimationFrame(step); return; }
      index.style.webkitMaskImage = index.style.maskImage = index.style.opacity = ""; index.style.overflow = "";
      if (open) index.classList.add("full"); else index.classList.remove("shown");
    };
    maskAnim = requestAnimationFrame(step);
  }
  let wasOpen = false;
  new MutationObserver(() => {
    const open = document.body.classList.contains("nav-open");
    if (open !== wasOpen && phone()) runMask(open);
    wasOpen = open;
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  index.addEventListener("click", ev => {
    const a = ev.target.closest("a"); if (!a) return;
    document.body.classList.remove("nav-open"); listBtn.setAttribute("aria-expanded", "false");
    // wide screen: off to another room, the list fades and stays away there (the room you are in: it stays)
    const id = (a.getAttribute("href") || "").slice(1);
    if (!phone() && id && secs.some(s => s.el.id === id) && id !== secs[active]?.el.id) {
      // only the room's entry stays while the page goes there, so you see the marker move; a moment after landing the list fades
      quietList = true; a.blur(); clearTimeout(idle); index.classList.add("focus");
      const settle = () => { if (!quietList) return; if (anim) { setTimeout(settle, 100); return; } setTimeout(() => { if (quietList) index.classList.add("faded"); }, 700); };
      setTimeout(settle, 100);
    }
  });
  function foldList(now) {
    // the list under the portrait stays in the page and scrolls away with it; the button bottom left
    // comes in once you are inside the first room
    const on = now >= 0;
    listBtn.classList.toggle("on", on);
    listBtn.classList.toggle("framed", on);
  }


  // ---------- jumps: links, buttons and fast scrolling ----------
  const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  // every scripted scroll is a jump: the frames stand still while it runs
  // dir: which arrow stays highlighted until the jump is over
  function animateTo(target, ms, curve = ease, done, dir) {
    target = clamp(target, 0, document.documentElement.scrollHeight - vh);
    frozen = true;
    arrows.classList.add("jumping");
    clearWaiting();
    const d0 = dir || Math.sign(target - scrollY);
    if (d0) { setWaiting(d0); (d0 > 0 ? downBtn : upBtn).classList.add("pulse"); }
    const finish = () => { anim = null; frozen = false; arrows.classList.remove("jumping"); clearWaiting(); kick(); haptic("land"); done?.(); };
    if (reduceMotion || ms <= 0) { setY(target, "hopp"); finish(); return; }
    const y0 = scrollY, d = target - y0, t0 = performance.now(), me = { target };
    dbg(`hopp-animasjon ${Math.round(y0)}→${Math.round(target)}`);
    anim = me;
    const step = t => {
      if (anim !== me) return;
      const k = Math.min(1, (t - t0) / ms);
      setY(y0 + d * curve(k), "hopp-animasjon");
      if (k < 1) requestAnimationFrame(step); else finish();
    };
    requestAnimationFrame(step);
  }
  // where to land in a room: the scroll position that matches where its frame stands,
  // so you come back to the room as you left it (a room you have not seen starts at the beginning)
  const landing = i => secs[i].top + (secs[i].L ? secs[i].shape.uAtProgress(secs[i].e) * secs[i].L : 0);
  // where everything is, read from the page right now (sizes can change after loading)
  function refreshTops() { for (const s of secs) s.top = s.el.offsetTop; loopTop = noLoop() ? 1e9 : loop.offsetTop; }
  const posOf = id => {
    refreshTops();
    if (id === "top") return 0;
    if (id === "loop") return loopTop;
    if (id === "flow") return Math.max(0, flowTop - G);
    const i = secs.findIndex(s => s.el.id === id);
    return i >= 0 ? landing(i) : document.getElementById(id)?.offsetTop ?? 0;
  };
  function go(id) {
    animateTo(posOf(id), PROFILE.jumpMs, ease);
    if (id !== "loop" && id !== "flow") history.replaceState(null, "", id === "top" ? location.pathname : `#${id}`);
  }
  document.addEventListener("click", e => {
    if (swallowClick && e.target.closest(".thumb")) { e.preventDefault(); swallowClick = false; return; }
    const a = e.target.closest('a[href^="#"]'), b = e.target.closest("[data-go]");
    if (a) {
      e.preventDefault();
      const id = a.getAttribute("href").slice(1), i = secs.findIndex(s => s.el.id === id);
      // from a cell of the statistics you always land at the start of the room
      if (i >= 0 && (a.classList.contains("spec-go") || a.classList.contains("g-title"))) { secs[i].e = 0; secs[i].prevTarget = null; }
      else if (i >= 0 && pick.i === i && pick.fx != null && lists[0].nav.contains(a)) {
        // the marker shows the middle of the screen: put that spot of the room in the middle
        const s = secs[i];
        s.e = s.travel ? clamp((pick.fx * (s.travel + vw) - vw / 2) / s.travel, 0, 1) : 0;
        s.prevTarget = null;
      }
      go(id);
    }
    else if (b) go(b.dataset.go);
  });



  // Fast or slow is decided by how a gesture STARTS:
  //   - The first steps (up to DECIDE_MS) are held back and measured: distance ÷ the time they took.
  //   - Slow start: the held-back distance is scrolled and the gesture scrolls normally, frame and all.
  //   - Fast start: the page waits. Nothing moves and the arrow in that direction lights up.
  //     Let go within PROFILE.holdMs and the page jumps. Keep going past holdMs and it scrolls normally after all.
  // Letting go: the steps stop and pause (mouse wheel, Windows), shrink (a Mac trackpad gliding on), or the finger lifts.
  const DECIDE_MS = 140;   // longest time a gesture is held back while its speed is measured
  const SLOW_MS = 50;      // a gesture still clearly slow after this is let through at once
  function report(speed, dur, how, jumped) {
    lastResult = `${jumped ? "Hopp" : "Ikke hopp"}: startfart ${nf(speed, 2)} px/ms, ${Math.round(dur)} ms, ${how}`;
    logUpdate(scrollY, active, true);
  }
  function jumpFrom(y0, dir) {
    refreshTops();
    const i = secs.findIndex(s => y0 >= s.top - 2 && y0 < s.top + s.L + vh * 0.5);
    if (i < 0) return null;
    if (dir > 0) return i + 1 < secs.length ? landing(i + 1) : phone() ? null : loopTop;   // the last room: round to the top (not on a phone)
    if (y0 > secs[i].top + secs[i].L + 2) return landing(i);   // past this room's frame: back into it
    return i > 0 ? landing(i - 1) : 0;
  }
  const limitFor = dir => (dir > 0 ? PROFILE.jumpDown : PROFILE.jumpUp);
  function setWaiting(dir) {
    (dir > 0 ? downBtn : upBtn).classList.add("ready");
  }
  function clearWaiting() { downBtn.classList.remove("ready", "pulse"); upBtn.classList.remove("ready", "pulse"); }

  // what to do with a gesture's held-back distance
  function release(me, how, t) {
    clearTimeout(me.timer);
    if (g === me) g = null;
    if (!anim) clearWaiting();
    const dur = t - me.t0;
    if (me.mode === "wait" && dur <= PROFILE.holdMs) {
      const target = jumpFrom(me.y0, me.dir);
      report(me.speed, dur, how, target != null);
      if (target == null || Math.abs(target - scrollY) <= 4) clearWaiting();
      if (target != null && Math.abs(target - scrollY) > 4) { animateTo(target, PROFILE.jumpMs, easeOut, null, me.dir); tail = { dir: me.dir, t, last: me.prev, start: me.prev, min: me.prev, rises: 0 }; }
      return;
    }
    if (me.mode === "measure") addY(me.acc, "hjul");       // ended before it could be judged: just scroll it
    report(me.speed, dur, how, false);
  }
  function toNormal(me) {                                  // slow start, or held on too long: scroll as usual
    clearWaiting();
    addY(me.acc, "hjul"); me.acc = 0;
    me.mode = "normal";
  }

  function wheelStep(ev, dy, t) {
    const mag = Math.abs(dy), dir = Math.sign(dy);
    if (tail) {
      // the glide after a jump: swallow it while it keeps shrinking or holding.
      // Steps that grow clearly again are a new push, measured as a new gesture.
      // A glide shrinks, with some jitter. Fingers back on the pad first give a clear drop to small steps,
      // then steps that grow twice in a row. Only that counts as a new push.
      tail.min = Math.min(tail.min, mag);
      const dropped = tail.min < Math.max(8, tail.start * 0.35);
      tail.rises = mag > tail.last * 1.3 + 2 ? tail.rises + 1 : 0;
      const newPush = dir !== tail.dir || t - tail.t > 150 || (dropped && tail.rises >= 2 && mag > tail.min * 2 + 4);
      if (!newPush) { tail.t = t; tail.last = mag; return true; }
      tail = null;
    }
    // a new push while a jump is running: a slow one takes over; a fast one is measured and jumps on from there
    const chaining = !!anim;
    if (g && (dir !== g.dir || t - g.lastT > 150)) release(g, "pause", g.lastT + 1);
    if (!g) g = { t0: t, y0: chaining ? anim.target : scrollY, dir, lastT: t, acc: 0, n: 0, mode: "measure", speed: 0, prev: mag, peakMag: mag, calm: 0, steps: [] };
    const me = g;
    me.acc += dy; me.n++;
    me.peakMag = Math.max(me.peakMag, mag);
    me.calm = mag <= me.prev + 0.5 ? me.calm + 1 : 0;
    me.prev = mag; me.lastT = t;
    clearTimeout(me.timer);
    me.timer = setTimeout(() => { if (g === me) release(me, "pause", me.lastT + 1); }, 120);

    if (me.mode === "measure") {
      // speed = the fastest stretch so far: steps over the last 60 ms ÷ the time they took
      // (a trackpad starts with small steps that grow, so the average from the start is too low)
      me.steps.push([t, Math.abs(dy)]);
      while (me.steps.length > 2 && t - me.steps[0][0] > 60) me.steps.shift();
      const span = t - me.steps[0][0] + 16;
      me.speed = Math.max(me.speed, me.steps.reduce((a, x) => a + x[1], 0) / span);
      const limit = limitFor(dir), age = t - me.t0;
      if (me.speed >= limit && me.n >= 2) { me.mode = "wait"; setWaiting(dir); logUpdate(scrollY, active, true); return true; }
      const accelerating = me.steps.length >= 2 && me.steps[me.steps.length - 1][1] > me.steps[me.steps.length - 2][1] * 1.15;
      if ((age >= SLOW_MS && me.speed < limit * 0.4 && !accelerating) || age >= DECIDE_MS) {
        if (chaining) { anim = null; frozen = false; arrows.classList.remove("jumping"); clearWaiting(); }   // slow push: you take over
        toNormal(me); return false;
      }
      return true;                                         // held back while measuring
    }
    if (me.mode === "wait") {
      if (me.calm >= 3 && mag < me.peakMag * 0.8) { release(me, "slapp styreflaten", t); return true; }
      if (t - me.t0 > PROFILE.holdMs) { toNormal(me); return false; }
      return true;                                         // waiting: the page stands still
    }
    return false;                                          // normal scrolling
  }
  addEventListener("wheel", ev => {
    if (viewer.open) { ev.preventDefault(); return; }
    if (ev.ctrlKey) return;
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? vh : 1;
    // sideways scrolling inside a room moves the frame: it is turned into ordinary scrolling, never a jump
    if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY) && active >= 0) {
      ev.preventDefault();
      if (!anim) addY(ev.deltaX * unit, "hjul sidelengs");
      return;
    }
    const dy = ev.deltaY * unit;
    if (!dy) return;
    if (wheelStep(ev, dy, ev.timeStamp)) ev.preventDefault();
  }, { passive: false });

  // ---------- the picture viewer: a click on a picture enlarges it to fill the screen, within the margins ----------
  // The page's text fades out under a see-through layer in the room's colour; the list beside it shows every
  // picture in the room, arrows at the bottom step sideways between them, and × top right closes.
  const viewer = { open: false, sec: -1, i: 0, from: null };
  const vImg = h("img", { class: "v-img", alt: "", draggable: "false" });
  const vGlow = h("img", { class: "v-glow", alt: "", "aria-hidden": "true", draggable: "false" });
  const vCap = h("p", { class: "v-cap" });
  const vList = h("nav", { class: "v-list", "aria-label": "Bilder i seksjonen" });
  const vCount = h("span", { class: "v-count" });
  // a picture that belongs to an article ("more" in the content): a button that leads to the article, opened like the article links
  const vMore = artLink({ href: "#", title: "Les mer" });   // the same pill with an arrow as the article links
  vMore.classList.add("v-more"); vMore.hidden = true;
  const vPrev = h("button", { class: "nav-btn v-prev", type: "button", "aria-label": "Forrige bilde" }, "←");
  const vNext = h("button", { class: "nav-btn v-next", type: "button", "aria-label": "Neste bilde" }, "→");
  const vX = h("button", { class: "v-x", type: "button", "aria-label": "Lukk bildevisningen" });
  vX.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1 1L13 13M13 1L1 13"/></svg>';
  const vVid = h("video", { class: "v-vid", playsinline: true, "webkit-playsinline": true, preload: "metadata" });
  const vPlay = h("button", { class: "nav-btn v-play", type: "button", "aria-label": "Spill av" });
  const playIcon = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 6.6v10.8a.6.6 0 0 0 .9.5l8.4-5.4a.6.6 0 0 0 0-1L9.9 6.1a.6.6 0 0 0-.9.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  const pauseIcon = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 6.5v11M15 6.5v11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  vPlay.innerHTML = playIcon;
  const vPlayShow = on => { vPlay.innerHTML = on ? pauseIcon : playIcon; vPlay.setAttribute("aria-label", on ? "Pause" : "Spill av"); };
  vVid.addEventListener("play", () => vPlayShow(true));
  vVid.addEventListener("pause", () => vPlayShow(false));
  vVid.addEventListener("ended", () => { vPlayShow(false); vVid.currentTime = 0; });
  vPlay.addEventListener("click", ev => { ev.stopPropagation(); if (vVid.paused) { vVid.muted = false; vVid.play().catch(() => {}); } else vVid.pause(); });
  const vBox = h("div", { class: "v-box" }, vGlow, vImg, vVid);
  const vEl = h("div", { class: "viewer", role: "dialog", "aria-modal": "true", "aria-label": "Bildevisning", hidden: "" },
    h("div", { class: "v-veil" }), vList, vBox, vCap, h("div", { class: "v-nav" }, vPrev, vCount, vPlay, vNext), vMore, vX);
  document.body.append(vEl);
  const picsOf = k => [...sections[k].items.filter(x => x.type === "image" || x.type === "video"), ...(sections[k].finder ? [{ ...sections[k].finder, alt: sections[k].finder.caption || sections[k].finder.alt, cutout: true }] : [])];
  // the browser's address bar: the room's colour while the viewer is open (as the see-through layer looks,
  // 42 % of it over white), otherwise white
  const themeMeta = document.querySelector('meta[name="theme-color"]') || document.head.appendChild(Object.assign(document.createElement("meta"), { name: "theme-color", content: "#ffffff" }));
  const veilColour = hex => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return "#ffffff";
    const n = parseInt(m[1], 16), mix = c => Math.round(c * 0.42 + 255 * 0.58).toString(16).padStart(2, "0");
    return `#${mix(n >> 16)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
  };
  // the space the picture may fill: the whole screen within the margins, beside the list on a wide screen
  // the viewer is fixed to the window: it measures the window as it is now (after turning the phone the page's own
  // measures follow a little later, and on its side Safari's small screen height is lower than what is shown)
  const W = () => document.documentElement.clientWidth, H = () => innerHeight, vPhone = () => W() <= 760;
  function vArea() {
    if (vPhone()) {
      // in the middle between the × and the strip of pictures (or the caption above it), measured where they stand:
      // they are fixed to the window, which grows when Safari hides its toolbar
      const xb = vX.getBoundingClientRect(), lb = vList.getBoundingClientRect();
      if (xb.height && lb.height) {
        const capTop = vCap.textContent ? vCap.getBoundingClientRect().top : Infinity;
        const top = xb.bottom + 20, bottom = Math.min(lb.top, capTop) - 20;
        return { x: 16, y: top, w: W() - 32, h: Math.max(80, bottom - top) };
      }
      const top = 64, bottom = 96 + 76 + 24 + (vCap.textContent ? 28 : 0);   // × above; the caption, the strip of pictures and the arrows below
      return { x: 16, y: top, w: W() - 32, h: H() - top - bottom };
    }
    // centred on the screen: the same margin on both sides, wide enough to clear the pictures in the list
    const right = Math.max(vList.getBoundingClientRect().left, ...[...vList.children].map(b => b.getBoundingClientRect().right));
    const m = Math.max(72, right + 40), mv = 100;
    // a phone on its side: the picture has the whole height, between the list on the left and the arrows, the × and
    // the caption on the right
    if (H() <= 500) {
      const G = 16, sb = safeProbe.getBoundingClientRect().height;
      const nav = vEl.querySelector(".v-nav").getBoundingClientRect(), xr = vX.getBoundingClientRect();
      // room for the caption to the right of the picture, between the × and the arrows
      const capRoom = vCap.textContent ? W() - nav.right + 150 + 20 : 0;
      // the whole room between the list and the buttons; the picture stands in the middle of the screen where it fits
      const ml = right + 24, mr = Math.max(W() - Math.min(nav.left, xr.left) + 24, capRoom);
      return { x: ml, y: G, w: Math.max(80, W() - ml - mr), h: Math.max(80, H() - G - Math.max(G, sb)), cx: W() / 2 };
    }
    // and never down onto the caption: at least the margin between them
    const capTop = vCap.textContent ? vCap.getBoundingClientRect().top - 24 : Infinity;
    return { x: m, y: mv, w: W() - 2 * m, h: Math.min(H() - mv, capTop) - mv };
  }
  // the pictures in the list share the height so they all fit under each other, as the sections do
  function vSize() {
    const n = picsOf(viewer.sec).length, gap = 14;
    vList.style.setProperty("--th", vPhone() ? "" : `${Math.max(28, Math.min(64, (H() - (H() <= 500 && !vPhone() ? 40 : 170) - gap * (n - 1)) / n)).toFixed(1)}px`);
  }
  function vFit(it) {
    const A = vArea(), ar = it.width / it.height;
    let w = A.w, hh = w / ar;
    if (hh > A.h) { hh = A.h; w = hh * ar; }
    const x = A.cx != null ? clamp(A.cx - w / 2, A.x, A.x + A.w - w) : A.x + (A.w - w) / 2;
    return { x, y: A.y + (A.h - hh) / 2, w, h: hh };
  }
  function vPlace(r) {
    viewer.r = r; for (const el of [vBox]) Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    // a phone on its side: the caption leans against the picture, at the top of the room between the × and the arrows
    if (H() <= 500 && !vPhone()) {
      const xr = vX.getBoundingClientRect(), nav = vEl.querySelector(".v-nav").getBoundingClientRect();
      vEl.style.setProperty("--cap-x", `${Math.round(r.x + r.w + 20)}px`);
      vEl.style.setProperty("--cap-y", `${Math.round(xr.bottom + 16)}px`);   // from the top of the room, growing downwards
    }
  }
  function vShow(i, dir = 0) {
    const ps = picsOf(viewer.sec); viewer.i = (i + ps.length) % ps.length;
    const it = ps[viewer.i];
    // a video: shown still at its first picture, played with the button between the arrows
    const isVid = it.type === "video";
    viewer.vid = isVid;
    if (!vVid.paused) vVid.pause();
    vEl.classList.toggle("is-vid", isVid);
    vBox.classList.toggle("ink", !!it.ink);
    if (isVid) { vVid.src = it.src; vVid.poster = it.poster || ""; vVid.setAttribute("aria-label", it.alt || "Video"); vGlow.src = it.poster || ""; vImg.removeAttribute("src"); vImg.alt = ""; vPlayShow(false); }
    else { vVid.removeAttribute("src"); vVid.load(); vImg.src = vGlow.src = it.src; vImg.alt = it.alt || ""; }
    vEl.style.setProperty("--tint", it.tint || sections[viewer.sec].color);
    vCap.textContent = it.caption || "";
    vMore.hidden = !it.more; if (it.more) vMore.href = it.more;
    vEl.classList.toggle("has-more", !!it.more);
    vBox.classList.toggle("cut", !!it.cutout);   // a cut-out picture: no frame of shadow around it
    vCount.textContent = `${viewer.i + 1} av ${ps.length}`;
    vPlace(vFit(it));
    zReset();
    if (dir) { vBox.animate([{ opacity: 0, transform: `translateX(${dir * 24}px)` }, { opacity: 1, transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.7,.2,1)" }); }
    vList.querySelectorAll("button").forEach((b, k) => b.setAttribute("aria-current", k === viewer.i ? "true" : "false"));
    vList.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function vOpen(k, i, fig) {
    haptic();
    viewer.open = true; viewer.sec = k;
    const s = sections[k];
    vEl.style.setProperty("--vc", s.color);
    themeMeta.content = veilColour(s.color);
    vList.replaceChildren(...picsOf(k).map((it, n) => h("button", { type: "button", class: "v-th", "aria-label": `Bilde ${n + 1}${it.alt ? `: ${it.alt}` : ""}` },
      h("img", { src: it.type === "video" ? it.poster : it.src, alt: "", loading: "lazy", decoding: "async", draggable: "false" }))));
    vSize();
    vEl.hidden = false;
    document.body.classList.add("viewing");
    vShow(i);
    // the picture grows out of where it stood on the page
    const src = fig?.querySelector(".pic")?.getBoundingClientRect(), to = vBox.getBoundingClientRect();
    if (src && src.width) {
      vBox.animate([{ transform: `translate(${src.left - to.left}px,${src.top - to.top}px) scale(${src.width / to.width},${src.height / to.height})` }, { transform: "none" }],
        { duration: 420, easing: "cubic-bezier(.2,.7,.2,1)" });
    }
    requestAnimationFrame(() => vEl.classList.add("on"));
    vX.focus({ preventScroll: true });
  }
  function vClose() {
    if (!viewer.open) return;
    if (!vVid.paused) vVid.pause();
    viewer.open = false;
    themeMeta.content = "#ffffff";
    zReset();
    vEl.classList.remove("on");
    document.body.classList.remove("viewing");
    // back to its place on the page, when that place is on the screen
    const fig = rooms[viewer.sec].querySelector(`.track > figure[data-img="${viewer.i}"]`);
    const src = fig?.querySelector(".pic")?.getBoundingClientRect(), to = vBox.getBoundingClientRect();
    const seen = src && src.width && src.right > 0 && src.left < vw && src.bottom > 0 && src.top < vh;
    const a = vBox.animate(seen
      ? [{ transform: "none" }, { transform: `translate(${src.left - to.left}px,${src.top - to.top}px) scale(${src.width / to.width},${src.height / to.height})` }]
      : [{ opacity: 1 }, { opacity: 0, transform: "scale(.96)" }], { duration: 340, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" });
    a.onfinish = () => { if (!viewer.open) { vEl.hidden = true; a.cancel(); } };
  }
  vX.addEventListener("click", vClose);
  vPrev.addEventListener("click", () => vShow(viewer.i - 1, -1));
  vNext.addEventListener("click", () => vShow(viewer.i + 1, 1));
  vList.addEventListener("click", ev => { const b = ev.target.closest(".v-th"); if (b) { const n = [...vList.children].indexOf(b); if (n !== viewer.i) vShow(n, n > viewer.i ? 1 : -1); else if (zm.s > 1) zReset(true); } });
  // a click anywhere but on the picture, the list or the buttons closes the viewer
  vEl.addEventListener("click", ev => { if (!ev.target.closest(".v-img, .v-box, .v-th, button")) vClose(); });
  addEventListener("keydown", ev => {
    if (!viewer.open) return;
    if (ev.key === "Escape") { ev.preventDefault(); if (zm.s > 1) zReset(true); else vClose(); }
    else if (ev.key === "ArrowRight") { ev.preventDefault(); vShow(viewer.i + 1, 1); }
    else if (ev.key === "ArrowLeft") { ev.preventDefault(); vShow(viewer.i - 1, -1); }
    else if ([" ", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(ev.key)) ev.preventDefault();
  });
  // turning the phone: placed again at once, and again when the window has settled (Safari reports the new size in steps)
  const vRelayout = () => { if (viewer.open) { vSize(); vShow(viewer.i); } };
  let vrt = 0;
  addEventListener("resize", () => { vRelayout(); requestAnimationFrame(vRelayout); clearTimeout(vrt); vrt = setTimeout(vRelayout, 350); });
  addEventListener("orientationchange", () => setTimeout(vRelayout, 500));
  // ---------- zoom: the wheel or two fingers, a double click or tap; drag to look around the picture ----------
  // Zoomed in, the arrows and the other pictures in the list give way: the chosen picture stays where it stood
  // in the list, with a black dot that shows which part of it fills the screen.
  const ZMAX = 8;
  const zm = { s: 1, x: 0, y: 0 };
  const vDot = h("span", { class: "v-dot", "aria-hidden": "true" });
  function zApply(ease) {
    const r = viewer.r; if (!r) return;
    const w = r.w * zm.s, hh = r.h * zm.s, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    // keep the picture on the screen: once it is larger than the screen it always covers it
    const keep = (t, size, c, view) => { const a = size / 2 - c, b = view - size / 2 - c; return clamp(t, Math.min(a, b), Math.max(a, b)); };
    if (zm.s <= 1.001) { zm.s = 1; zm.x = zm.y = 0; }
    zm.x = keep(zm.x, w, cx, W()); zm.y = keep(zm.y, hh, cy, H());
    vImg.style.transition = ease ? "transform .32s cubic-bezier(.2,.7,.2,1)" : "none";
    vImg.style.transform = zm.s > 1 ? `translate(${zm.x}px,${zm.y}px) scale(${zm.s})` : "";
    vEl.classList.toggle("zoomed", zm.s > 1);
    const cur = vList.querySelector('[aria-current="true"]');
    if (cur && vDot.parentNode !== cur) cur.append(vDot);
    const left = cx + zm.x - w / 2, top = cy + zm.y - hh / 2;
    vDot.style.left = `${clamp((W() / 2 - left) / w, 0, 1) * 100}%`;
    vDot.style.top = `${clamp((H() / 2 - top) / hh, 0, 1) * 100}%`;
  }
  function zoomAt(px, py, ns, ease) {
    if (viewer.vid) return;   // a video is not zoomed
    const r = viewer.r; if (!r) return;
    ns = clamp(ns, 1, ZMAX);
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, k = ns / zm.s;
    zm.x = (px - cx) - (px - cx - zm.x) * k; zm.y = (py - cy) - (py - cy - zm.y) * k; zm.s = ns;
    zApply(ease);
  }
  function zReset(ease) { zm.s = 1; zm.x = zm.y = 0; zApply(ease); }
  vEl.addEventListener("wheel", ev => {
    if (!viewer.open || ev.target.closest(".v-list")) return;
    ev.preventDefault();
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? vh : 1;
    zoomAt(ev.clientX, ev.clientY, zm.s * Math.exp(-ev.deltaY * unit * (ev.ctrlKey ? 0.01 : 0.002)));
  }, { passive: false });
  // fingers and the mouse: one pointer drags (or, not zoomed, swipes to the next picture), two pinch
  const pts = new Map(); let zg = null, lastTap = null;
  const mid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
  vBox.addEventListener("pointerdown", ev => {
    if (ev.button > 0) return;
    vBox.setPointerCapture?.(ev.pointerId);
    pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pts.size === 1) zg = { x0: ev.clientX, y0: ev.clientY, t0: ev.timeStamp, px: ev.clientX, py: ev.clientY, moved: false, pinched: false };
    else if (pts.size === 2 && zg) { zg.pinched = true; zg.m = mid(); }
  });
  vBox.addEventListener("pointermove", ev => {
    const p = pts.get(ev.pointerId); if (!p || !zg) return;
    p.x = ev.clientX; p.y = ev.clientY;
    if (pts.size >= 2) {
      const m = mid(), o = zg.m;
      zoomAt(m.x, m.y, zm.s * m.d / o.d);
      zm.x += m.x - o.x; zm.y += m.y - o.y; zApply();
      zg.m = m;
    } else {
      if (Math.hypot(ev.clientX - zg.x0, ev.clientY - zg.y0) > 6) zg.moved = true;
      if (zm.s > 1 && zg.moved) { zm.x += ev.clientX - zg.px; zm.y += ev.clientY - zg.py; zApply(); }
      zg.px = ev.clientX; zg.py = ev.clientY;
    }
  });
  const ptEnd = ev => {
    if (!pts.delete(ev.pointerId) || !zg) return;
    if (pts.size === 1) { const [q] = pts.values(); zg.px = q.x; zg.py = q.y; return; }   // one finger left: go on dragging
    if (pts.size) return;
    const g0 = zg; zg = null;
    if (ev.type === "pointercancel" || g0.pinched) { lastTap = null; return; }
    const dx = ev.clientX - g0.x0, dy = ev.clientY - g0.y0;
    if (!g0.moved && ev.timeStamp - g0.t0 < 350) {
      // a double click or a double tap zooms in on that spot, or back out
      if (lastTap && ev.timeStamp - lastTap.t < 320 && Math.hypot(ev.clientX - lastTap.x, ev.clientY - lastTap.y) < 30) {
        lastTap = null;
        if (zm.s > 1) zReset(true); else zoomAt(ev.clientX, ev.clientY, 3, true);
      } else lastTap = { t: ev.timeStamp, x: ev.clientX, y: ev.clientY };
      return;
    }
    lastTap = null;
    if (zm.s === 1 && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) vShow(viewer.i + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
  };
  vBox.addEventListener("pointerup", ptEnd);
  vBox.addEventListener("pointercancel", ptEnd);
  // the finder opens in the viewer, as the last of the room's pictures
  for (const f of document.querySelectorAll(".finder")) f.addEventListener("click", () => { if (!viewer.open) vOpen(+f.dataset.sec, +f.dataset.img, f); });
  // videos: a tap (not a drag) plays or pauses; one plays at a time, and it stops when it leaves the screen
  const vids = [...main.querySelectorAll("figure.vid")];
  const vStop = f => { const v = f.querySelector("video"); if (!v.paused) v.pause(); };
  const vToggle = f => {
    const v = f.querySelector("video");
    if (v.paused) { vids.forEach(g => g !== f && vStop(g)); if (v.ended) v.currentTime = 0; v.play().catch(() => {}); }
    else v.pause();
  };
  // a video that plays by itself: silent and on a loop while it is on screen; a tap brings the sound, another tap takes it away
  const autos = vids.filter(f => f.classList.contains("auto"));
  const quiet = f => { const v = f.querySelector("video"); v.muted = true; f.classList.remove("loud"); f.querySelector(".snd").setAttribute("aria-label", "Slå på lyden"); };
  const vSound = f => {
    const v = f.querySelector("video");
    if (v.muted) { vids.forEach(g => g !== f && (g.classList.contains("auto") ? quiet(g) : vStop(g))); v.muted = false; f.classList.add("loud"); f.querySelector(".snd").setAttribute("aria-label", "Slå av lyden"); if (v.paused) v.play().catch(() => {}); }
    else quiet(f);
  };
  for (const f of autos) {
    const v = f.querySelector("video");
    v.muted = true; v.defaultMuted = true; v.loop = true; v.setAttribute("muted", ""); v.preload = "metadata";
    f.querySelector(".snd").addEventListener("click", ev => { ev.stopPropagation(); vSound(f); });
  }
  for (const f of vids) {
    const v = f.querySelector("video");
    v.addEventListener("play", () => f.classList.add("playing"));
    v.addEventListener("pause", () => f.classList.remove("playing"));
    v.addEventListener("ended", () => { f.classList.remove("playing"); v.currentTime = 0; v.load(); });   // back to the still frame
    // a tap or click on the button goes through the taps on the video below (so two of them open the viewer); the keyboard comes here
    f.querySelector(".play").addEventListener("click", ev => { ev.stopPropagation(); if (ev.detail === 0) f.classList.contains("auto") ? vSound(f) : vidOpen(f); });
  }
  if (vids.length && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(es => es.forEach(e => {
      const f = e.target, auto = f.classList.contains("auto");
      if (!e.isIntersecting) { vStop(f); if (auto) quiet(f); }
      else if (auto && e.intersectionRatio >= .5) f.querySelector("video").play().catch(() => {});
    }), { threshold: [0, .5] });
    vids.forEach(f => io.observe(f));
  }
  let downVid = null, vidTap = null;
  const vidOpen = f => { vStop(f); vOpen(+f.dataset.sec, +f.dataset.img, f); vVid.muted = false; vVid.play().catch(() => {}); };
  main.addEventListener("pointerdown", ev => {
    const f = ev.target.closest("figure.vid");
    downVid = f && !ev.target.closest("a, button:not(.play)") ? { f, x: ev.clientX, y: ev.clientY, t: ev.timeStamp } : null;
  }, true);
  main.addEventListener("pointerup", ev => {
    const d = downVid; downVid = null;
    if (!d || viewer.open || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 8 || ev.timeStamp - d.t > 600) return;
    // a video that does not play by itself opens in the viewer and plays there
    if (!d.f.classList.contains("auto")) { vidOpen(d.f); return; }
    // one that plays by itself: a tap gives it sound, a second tap at once (taking the sound back) opens it in the viewer
    const twice = vidTap && vidTap.f === d.f && ev.timeStamp - vidTap.t < 380;
    vidTap = twice ? null : { f: d.f, t: ev.timeStamp };
    vSound(d.f);
    if (twice) vidOpen(d.f);
  }, true);
  // a click (not a drag) on a picture in a room opens it
  let downFig = null;
  main.addEventListener("pointerdown", ev => {
    const f = ev.target.closest("figure[data-img]:not(.vid)");
    downFig = f && !ev.target.closest("a, button") ? { f, x: ev.clientX, y: ev.clientY, t: ev.timeStamp } : null;
  }, true);
  main.addEventListener("pointerup", ev => {
    const d = downFig; downFig = null;
    if (!d || viewer.open || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 8 || ev.timeStamp - d.t > 600) return;
    const it = picsOf(+d.f.dataset.sec)[+d.f.dataset.img];
    if (it?.goto) goToPic(it.goto.sec, it.goto.img, d.f); else vOpen(+d.f.dataset.sec, +d.f.dataset.img, d.f);
  }, true);
  // from the gallery to the picture in its article: the room stands with that picture in the middle of the
  // screen, and the picture lights up once you are there
  hero.addEventListener("click", ev => { const f = ev.target.closest("figure[data-goto-sec]"); if (f) goToPic(f.dataset.gotoSec, +f.dataset.gotoImg, f); });
  function goToPic(id, n, from) {
    const i = secs.findIndex(s => s.el.id === id); if (i < 0) return;
    const s = secs[i], fig = s.track.querySelector(`:scope > figure[data-img="${n}"]`);
    const w = fig?.offsetWidth || 0;
    s.e = w && s.travel ? clamp((fig.offsetLeft + w / 2 - vw / 2) / s.travel, 0, 1) : 0;
    s.prevTarget = null;
    // the picture you pressed flies straight to its place in the article while the page goes there: position,
    // rotation and size change together, aimed each frame at where the picture stands now, so it lands in one go
    const to = (w ? fig : s.head.querySelector(".head-pic"))?.querySelector(".pic");
    const src = from?.querySelector(".pic"), r0 = src?.getBoundingClientRect();
    if (!(to && r0?.width) || reduceMotion) { animateTo(posOf(id), PROFILE.jumpMs, ease); history.replaceState(null, "", `#${id}`); return; }
    // the picture's own size and centre (its box on the screen is bigger when it is tilted)
    const w0 = src.offsetWidth, h0 = src.offsetHeight, cx0 = r0.left + r0.width / 2, cy0 = r0.top + r0.height / 2;
    const rot0 = parseFloat(getComputedStyle(from).rotate) || 0;
    const ghost = h("img", { class: `ghost${from.classList.contains("cutout") ? " cut" : ""}`, src: src.currentSrc || src.src, alt: "", "aria-hidden": "true" });
    const place = k => {
      const r1 = to.getBoundingClientRect(), w1 = to.offsetWidth || r1.width, h1 = to.offsetHeight || r1.height;
      const cx = cx0 + (r1.left + r1.width / 2 - cx0) * k, cy = cy0 + (r1.top + r1.height / 2 - cy0) * k;
      const gw = w0 + (w1 - w0) * k, gh = h0 + (h1 - h0) * k;
      Object.assign(ghost.style, { left: `${cx - gw / 2}px`, top: `${cy - gh / 2}px`, width: `${gw}px`, height: `${gh}px`, rotate: `${rot0 * (1 - k)}deg` });
    };
    place(0); document.body.append(ghost); to.style.opacity = "0";
    const t0 = performance.now(), dur = Math.max(PROFILE.jumpMs, 500);
    let arrived = false;
    const fly = now => {
      const p = Math.min(1, (now - t0) / dur);
      place(ease(p));
      if (p < 1 || (!arrived && now - t0 < dur + 800)) return requestAnimationFrame(fly);
      requestAnimationFrame(() => { place(1); to.style.opacity = ""; ghost.remove(); });
    };
    requestAnimationFrame(fly);
    animateTo(posOf(id), dur, ease, () => { arrived = true; });
    history.replaceState(null, "", `#${id}`);
  }

  // ---------- drag inside the rooms, with the mouse or a finger ----------
  // A drag anywhere from straight up to 45° down to the left moves the frame forwards (like pulling the picture
  // along); the opposite way, from straight down to 45° up to the right, moves it back.
  // The drag is measured along one axis (22.5° below the horizontal, to the right), so every direction in that
  // range counts. A fast, short drag (over the jump speed, let go within PROFILE.holdMs) jumps.
  const DRAG_AXIS = 22.5 * Math.PI / 180, DRAG_GAIN = 1.4;
  const EDGE = 32;                                         // px along the right edge left to the browser
  // A finger: up and down is the browser's own scrolling (touch-action: pan-y), glide and all. A sideways drag is
  // the page's: the pictures follow the finger, and glide on a little when you let go.
  // a flick jumps only when the finger is clearly fast as it lets go: 2.4 px/ms (about 2.4 m/s… on screen, a
  // decisive throw), within 350 ms of touching; an ordinary swipe glides
  const TOUCH_GAIN = 1.5, TOUCH_JUMP = 2.4, TOUCH_HOLD = 350;   // finger px/ms at release, ms
  let coastRaf = 0;
  const stopCoast = () => { cancelAnimationFrame(coastRaf); coastRaf = 0; };
  function coast(v) {
    stopCoast(); dbg(`glir ${v.toFixed(2)} px/ms`);
    let t0 = performance.now();
    const step = t => {
      const dt = Math.min(40, t - t0); t0 = t;
      addY(v * dt, "gli");
      v *= Math.pow(0.995, dt);
      coastRaf = Math.abs(v) > 0.03 ? requestAnimationFrame(step) : 0;
    };
    coastRaf = requestAnimationFrame(step);
  }
  const ax = Math.cos(DRAG_AXIS), ay = Math.sin(DRAG_AXIS);
  // A drag is worked out from where it began, never step by step from where the page is now: on an iPhone the
  // page's scroll position is read back late, and adding each step to it made the page overshoot, swing back
  // and run away (to positions in the millions). Each move sets one place to scroll to.
  // A sideways finger: the room's pictures move exactly as far as the finger did. At the start and end of a room
  // the frame moves slowly, so the scroll goes further there. Past the ends, it scrolls on.
  function sidewaysTo(d, tx) {
    const s = secs[d.sec];
    if (!s || !s.travel || !s.L || d.y0 < s.top - vh || d.y0 > s.top + s.L + vh) return d.y0 - tx * TOUCH_GAIN;
    const e0 = s.shape.progressAt(clamp((d.y0 - s.top) / s.L, 0, 1)), e = e0 - tx / s.travel;
    if (e < 0) return s.top + e * s.travel * TOUCH_GAIN;
    if (e > 1) return s.top + s.L + (e - 1) * s.travel * TOUCH_GAIN;
    return s.top + s.shape.uAtProgress(e) * s.L;
  }
  let drag = null, dragMoved = false;
  main.addEventListener("pointerdown", ev => {
    if (ev.button > 0 || ev.target.closest("a, button")) return;
    // a finger along the right edge belongs to the phone's own scroll bar (iPhone: drag it to scroll fast)
    if (ev.pointerType !== "mouse" && ev.clientX > vw - EDGE) return;
    const st = ev.target.closest(".stage"); if (!st) return;
    stopCoast();
    if (anim) { anim = null; frozen = false; arrows.classList.remove("jumping"); clearWaiting(); }
    drag = { id: ev.pointerId, touch: ev.pointerType !== "mouse", x: ev.clientX, y: ev.clientY, sx: ev.clientX, sy: ev.clientY,
      t0: ev.timeStamp, lt: ev.timeStamp, y0: scrollY, want: scrollY, v: 0, fv: 0, peak: 0, dist: 0, axis: null,
      sec: secs.findIndex(s => s.el.contains(st)) };
    dragMoved = false;
    // a mouse drag moves the pictures; it should not select the text it passes over
    if (!drag.touch) { document.documentElement.classList.add("mdrag"); getSelection()?.removeAllRanges(); }
    if (DEBUG && drag.touch) dbg(`finger ned, y ${Math.round(scrollY)}, rom ${drag.sec}`);
    st.setPointerCapture(ev.pointerId);
  });
  main.addEventListener("pointermove", ev => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    drag.x = ev.clientX; drag.y = ev.clientY;
    const tx = ev.clientX - drag.sx, ty = ev.clientY - drag.sy;
    // a finger keeps to the direction it set out in: sideways, the pictures follow it; up and down, the page
    // scrolls (left or up is forwards)
    if (drag.touch && !drag.axis && Math.hypot(tx, ty) > 6) drag.axis = Math.abs(tx) > Math.abs(ty) ? "x" : "y";
    // up and down belongs to Safari (touch-action: pan-y), glide included: the page only follows the scroll
    if (drag.touch && drag.axis === "y") { drag = null; return; }
    if (!dragMoved && Math.hypot(tx, ty) > 4 && (!drag.touch || drag.axis)) { dragMoved = true; document.body.classList.add("dragging"); hideListSoon(); }
    if (!dragMoved) return;
    let want = !drag.touch ? drag.y0 - (tx * ax + ty * ay) * DRAG_GAIN   // mouse
      : drag.axis === "x" ? sidewaysTo(drag, tx)
      : drag.y0 - ty * TOUCH_GAIN;
    want = clamp(want, 0, Math.max(0, document.documentElement.scrollHeight - innerHeight));
    const along = want - drag.want;
    drag.want = want; drag.dist = want - drag.y0;
    setY(want, "dra");
    const dt = Math.max(1, ev.timeStamp - drag.lt); drag.lt = ev.timeStamp;
    drag.v = clamp(drag.v * 0.6 + (along / dt) * 0.4, -8, 8);
    if (drag.touch) drag.fv = clamp(drag.fv * 0.5 + (-(drag.axis === "x" ? dx : dy) / dt) * 0.5, -8, 8);   // the finger's own speed, forwards positive
    drag.peak = Math.max(drag.peak, Math.abs(drag.v));
    const dir = Math.sign(drag.v);
    const lim = drag.touch ? TOUCH_JUMP : limitFor(dir), hold = drag.touch ? TOUCH_HOLD : PROFILE.holdMs;
    if (!drag.touch && Math.abs(drag.v) >= lim && ev.timeStamp - drag.t0 <= hold) setWaiting(dir); else clearWaiting();
  });
  function endDrag(ev) {
    document.documentElement.classList.remove("mdrag");
    if (!drag || ev.pointerId !== drag.id) return;
    const me = drag; drag = null;
    document.body.classList.remove("dragging");
    clearWaiting();
    if (!dragMoved) return;
    const dur = ev.timeStamp - me.t0, dir = Math.sign(me.dist);
    // a finger jumps on how fast it is moving when it lets go (a flick); the mouse on its top speed
    const still = ev.timeStamp - me.lt > 80;                // the finger stopped before lifting: no flick
    // a finger never jumps between rooms: it glides on and stops (the arrows and the list jump)
    const fast = !me.touch && me.peak >= limitFor(dir) && dur <= PROFILE.holdMs;
    const target = fast ? jumpFrom(me.y0, dir) : null;
    if (me.touch) dbg(`slipp: finger ${me.fv.toFixed(2)} px/ms, ${Math.round(dur)} ms${fast ? ", hopper" : ""}`);
    report(me.touch ? Math.abs(me.fv) : me.peak, dur, "slapp draget", target != null);
    if (target != null) animateTo(target, PROFILE.jumpMs, easeOut, null, dir);
    else if (me.touch && !still) coast(me.v);
  }
  // a finger on the screen takes over from any scripted scrolling: no jump or glide goes on fighting it
  addEventListener("touchstart", () => {
    stopCoast();
    if (anim) { anim = null; frozen = false; arrows.classList.remove("jumping"); clearWaiting(); kick(); }
  }, { passive: true, capture: true });
  // A finger: Safari scrolls up and down itself, with its own glide (two scrolls on top of each other made the
  // page jump about). The page takes only a sideways drag, and then keeps Safari out of it for certain.
  main.addEventListener("touchmove", ev => { if (drag && drag.touch && drag.axis === "x" && ev.cancelable) ev.preventDefault(); }, { passive: false });
  main.addEventListener("pointerup", endDrag);
  main.addEventListener("pointercancel", endDrag);
  // a drag is not a click on what is under it
  main.addEventListener("click", ev => { if (dragMoved) { ev.preventDefault(); ev.stopPropagation(); dragMoved = false; } }, true);
  main.addEventListener("dragstart", ev => ev.preventDefault());
  function hideListSoon() { index.classList.add("faded"); }

  // open at the section named in the address
  const id = location.hash.slice(1);
  if (id && document.getElementById(id)) setY(posOf(id), "adresse");
  else if (id === "statistikk" && DATA_SITE?.stats) openStats();
  showList();
  dbg(`startet, y ${Math.round(scrollY)}`);
}

// ---------- boot ----------
(async () => {
  try {
    const res = await fetch(app.dataset.content || "content.json");
    if (!res.ok) throw new Error(res.status);
    start(render(await res.json()));
  } catch (err) {
    console.error(err);
    const st = document.getElementById("status"); if (st) st.textContent = "Fant ikke innholdet. Sjekk at content.json ligger ved siden av siden.";
  }
})();
