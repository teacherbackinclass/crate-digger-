/* The shelf: a hand-built 3D carousel that stays smooth on iPhone.
   - Only the records near the screen exist in the page (a small pool, reused as you move).
   - Dragging, momentum and snapping are done here instead of with native scrolling,
     and each frame only writes one transform per record.
   Two layouts share the engine:
     "rack":  records stand side by side, all turned the same way, so you see spines and a sliver of each cover.
     "stack": sleeves are layered vertically, receding above and below a hero cover. */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createShelf(stage, opts) {
  const s = { anchor: 0, zoom: 1,
    layout: "rack", n: 0, pos: 0, target: 0, vel: 0, raf: 0,
    pool: new Map(), free: [], size: 280, drag: null, lastT: 0, current: -1, suppressClick: false
  };
  const world = document.createElement("div");
  world.className = "shelf-world";
  stage.appendChild(world);

  function measure() {
    const r = stage.getBoundingClientRect();
    /* Lights Down has the whole screen, so records may grow a little bigger there. */
    const big = document.body.classList.contains("lights-down") ? 1.3 : 1;
    if (s.layout === "rack") s.size = clamp(Math.min(r.width * (big > 1 ? 0.56 : 0.42), r.height * 0.62), 130, 280 * big);
    else s.size = clamp(Math.min(r.width * 0.62, r.height * 0.46), 150, 300 * big);
    s.size *= s.zoom; /* pinch-zoom in Lights Down */
    stage.style.setProperty("--size", s.size + "px");
    stage.style.setProperty("--stage-h", r.height + "px");
    /* The rack's V is centred in the space right of the frosted panel (the whole stage on a phone). */
    s.anchor = 0;
    if (s.layout === "rack") {
      const panel = stage.querySelector(".shelf-panel");
      const pr = panel && panel.offsetParent ? panel.getBoundingClientRect() : null;
      if (pr && pr.width) s.anchor = (pr.right - r.left) / 2;
      /* A close camera, looking straight down the middle of the V, so the centre record is pure spine
         and the covers either side visibly recede. The perspective lives on the inner world, not the
         stage: Safari drops a parent's perspective inside a rounded, clipped box and draws it flat. */
      stage.style.perspective = "none";
      world.style.transformOrigin = "calc(50% + " + s.anchor.toFixed(1) + "px) 50%";
      world.style.transform = "perspective(" + Math.round(s.size * 2.3) + "px)";
    } else {
      stage.style.perspective = "";
      world.style.transform = "";
      world.style.transformOrigin = "";
    }
  }

  /* How far a record sits from the middle and how it's turned, for a distance d (in records). */
  function place(d, kk = 1) {
    const ad = Math.abs(d), sg = Math.sign(d), k = Math.min(ad, 1), rest = Math.max(ad - 1, 0);
    const S = s.size;
    if (s.layout === "rack") {
      /* A mirrored V. The current record stands side-on in the middle, so you see only its spine.
         Records either side turn their covers in toward it, spine on the outside nearest you and the
         cover receding toward the middle, tucked behind the next spine in. Spines sit on an even
         rhythm with clear gaps, and records further out drift back and flatten a little. */
      const P = rackPitch();
      const e = k * k * (3 - 2 * k); /* smoothstep 0..1 across the first record */
      /* The row follows a gentle arc: the middle spine sits closest to you and the ends curve
         away, turning a little more toward you so you see more of their covers. */
      const R = S * 4.2, phi = (ad * P) / R;
      const X = sg * R * Math.sin(phi) + s.anchor;
      const Z = -R * (1 - Math.cos(phi));
      /* Every cover should *look* equally steep near the middle. Records off to the side are seen at an
         angle, so they turn further by that viewing angle; further out they open up a touch along the arc. */
      const view = Math.atan((ad * P) / (S * 2.3)) * 180 / Math.PI;
      const open = Math.min(rest, 5) * 1.5 + phi * 180 / Math.PI * 0.35;
      const th = (90 - e * (90 - (73 + view - open))) * Math.PI / 180;
      /* Smaller sleeves (10", 7", CD) stand on the same shelf: same baseline, scaled size. */
      const half = S * kk / 2, c = Math.cos(th), sn = Math.sin(th);
      const Y = (1 - kk) * S / 2;
      /* Every record faces the same way, like a real shelf: right of the middle a record turns -θ
         and shows its front; left of it, it turns θ-180 and shows its back. Either way the same
         (right-hand) spine is the edge nearest you. Placed so the spine, not the box centre, lands on X. */
      const left = d < 0 || (d === 0 && s.pos > s.target);
      const cx = left ? X + half * c : X - half * c;
      const cz = Z - half * sn;
      const deg = (left ? th * 180 / Math.PI - 180 : -th * 180 / Math.PI);
      return { t: "translate3d(" + cx.toFixed(1) + "px," + Y.toFixed(1) + "px," + cz.toFixed(1) + "px) rotateY(" + deg.toFixed(2) + "deg)", shade: Math.min(0.06 + rest * 0.05, 0.4) * k, edge: ad < 0.12 };
    }
    const pitch = Math.max(16, S * 0.085);
    const y = sg * (k * (S * 0.62) + rest * pitch);
    const rx = sg * k * 68;
    const z = -k * S * 0.3 - rest * 3;
    const sc = 1 - k * 0.06 - Math.min(rest, 8) * 0.012;
    return { t: "translate3d(0," + y.toFixed(1) + "px," + z.toFixed(1) + "px) rotateX(" + rx.toFixed(1) + "deg) scale(" + sc.toFixed(3) + ")", shade: Math.min(0.12 * k + rest * 0.05, 0.65) };
  }

  function rackPitch() { return Math.max(40, s.size * 0.4); }

  function range() {
    const r = stage.getBoundingClientRect();
    if (s.layout === "rack") {
      const half = r.width / 2, P = rackPitch();
      const L = clamp(Math.ceil((half + s.anchor) / P) + 3, 3, 40), Rr = clamp(Math.ceil((half - s.anchor) / P) + 3, 3, 60);
      return [Math.max(0, Math.floor(s.pos) - L), Math.min(s.n - 1, Math.ceil(s.pos) + Rr)];
    }
    const half = r.height / 2;
    const R = clamp(Math.ceil((half - s.size * 0.62) / Math.max(16, s.size * 0.085)) + 2, 3, 40);
    return [Math.max(0, Math.floor(s.pos) - R), Math.min(s.n - 1, Math.ceil(s.pos) + R)];
  }

  function nodeFor(i) {
    let el = s.pool.get(i);
    if (el) return el;
    el = s.free.pop() || document.createElement("div");
    el.className = "rk";
    el.dataset.i = i;
    el.innerHTML = opts.renderItem(i);
    sizeNode(el, i);
    if (!el.parentNode) world.appendChild(el);
    el.hidden = false;
    s.pool.set(i, el);
    if (opts.hydrate) opts.hydrate(el);
    return el;
  }

  /* Each record keeps its real proportions: k scales the sleeve, t the spine. */
  function sizeNode(el, i) {
    const z = opts.sizeOf ? opts.sizeOf(i) : { k: 1, t: 1 };
    el._k = z.k;
    el.style.setProperty("--k", z.k.toFixed(3));
    el.style.setProperty("--tk", z.t.toFixed(2));
  }

  function draw() {
    if (!s.n) { world.innerHTML = ""; s.pool.clear(); s.free = []; return; }
    const [a, b] = range();
    for (const [i, el] of s.pool) {
      if (i < a || i > b) { s.pool.delete(i); el.hidden = true; s.free.push(el); }
    }
    for (let i = a; i <= b; i++) {
      const el = nodeFor(i);
      const d = i - s.pos, p = place(d, el._k || 1);
      el.style.transform = p.t;
      el.style.zIndex = String(1000 - Math.round(Math.abs(d) * 10));
      el.style.setProperty("--shade", p.shade.toFixed(2));
      if (!!p.edge !== el.classList.contains("edge")) el.classList.toggle("edge", !!p.edge);
    }
    const cur = clamp(Math.round(s.pos), 0, s.n - 1);
    if (cur !== s.current) {
      const old = s.pool.get(s.current);
      if (old) old.classList.remove("on");
      s.current = cur;
      if (opts.onCurrent) opts.onCurrent(cur);
    }
    const el = s.pool.get(cur);
    if (el && !el.classList.contains("on")) el.classList.add("on");
  }

  /* Eases toward the target; stops the loop once settled so nothing runs at rest. */
  function tick(t) {
    s.raf = 0;
    if (s.drag) return;
    const dt = Math.min(48, t - (s.lastT || t)) / 16.67;
    s.lastT = t;
    const diff = s.target - s.pos;
    if (Math.abs(diff) < 0.001) { s.pos = s.target; draw(); s.lastT = 0; return; }
    s.pos += diff * (1 - Math.pow(1 - 0.2, dt));
    draw();
    s.raf = requestAnimationFrame(tick);
  }
  function animate() { if (!s.raf) { s.lastT = 0; s.raf = requestAnimationFrame(tick); } }

  function goTo(i, smooth = true) {
    s.target = clamp(Math.round(i), 0, Math.max(0, s.n - 1));
    if (!smooth || matchMedia("(prefers-reduced-motion: reduce)").matches) { s.pos = s.target; draw(); return; }
    animate();
  }

  /* ---------- Input ---------- */
  const axis = () => (s.layout === "rack" ? "x" : "y");
  /* In the rack a record follows your finger one to one. */
  const unit = () => (s.layout === "rack" ? rackPitch() : Math.max(34, s.size * 0.2));

  stage.addEventListener("pointerdown", (e) => {
    if (s.paused) return;
    if (e.button !== 0 || e.target.closest("button, a, input, .shelf-panel")) return;
    s.drag = { id: e.pointerId, start: axis() === "x" ? e.clientX : e.clientY, from: s.pos, moved: false, samples: [] };
    cancelAnimationFrame(s.raf); s.raf = 0;
  });
  /* Stop the browser's native image drag from stealing the gesture. */
  stage.addEventListener("dragstart", (e) => e.preventDefault());
  stage.addEventListener("pointermove", (e) => {
    const d = s.drag;
    if (!d || e.pointerId !== d.id) return;
    const v = axis() === "x" ? e.clientX : e.clientY;
    const delta = v - d.start;
    if (!d.moved && Math.abs(delta) > 6) { d.moved = true; try { stage.setPointerCapture(d.id); } catch (err) { /* ignore */ } stage.classList.add("dragging"); }
    if (!d.moved) return;
    e.preventDefault();
    let p = d.from - delta / unit();
    if (p < 0) p = p * 0.35; /* rubber band at the ends */
    if (p > s.n - 1) p = s.n - 1 + (p - (s.n - 1)) * 0.35;
    s.pos = p;
    d.samples.push([performance.now(), p]);
    if (d.samples.length > 6) d.samples.shift();
    draw();
  });
  function release(e) {
    const d = s.drag;
    if (!d || (e && e.pointerId !== d.id)) return;
    s.drag = null;
    stage.classList.remove("dragging");
    if (!d.moved) return;
    s.suppressClick = true;
    setTimeout(() => { s.suppressClick = false; }, 60);
    let v = 0;
    if (d.samples.length > 1) {
      const [t0, p0] = d.samples[0], [t1, p1] = d.samples[d.samples.length - 1];
      if (t1 > t0) v = (p1 - p0) / (t1 - t0); /* records per ms */
    }
    goTo(s.pos + clamp(v * 260, -12, 12));
  }
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);
  /* Only the stage losing capture ends a drag. On touch screens the record under your finger holds
     the pointer at first; when the stage takes it over, that record's "lost capture" bubbles up here
     and used to end the swipe before it started. */
  stage.addEventListener("lostpointercapture", (e) => { if (e.target === stage) release(e); });

  let wheelAcc = 0, wheelT = 0;
  stage.addEventListener("wheel", (e) => {
    if (s.paused) return;
    const dd = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!dd) return;
    e.preventDefault();
    const now = performance.now();
    if (now - wheelT > 220) wheelAcc = 0;
    wheelT = now;
    wheelAcc += dd;
    const step = e.deltaMode === 1 ? 1 : 60;
    if (Math.abs(wheelAcc) >= step) {
      const n = Math.trunc(wheelAcc / step);
      wheelAcc -= n * step;
      goTo(s.target + n);
    }
  }, { passive: false });

  stage.addEventListener("click", (e) => {
    if (s.suppressClick || s.paused) return;
    const it = e.target.closest(".rk");
    if (!it) return;
    const i = Number(it.dataset.i);
    if (s.layout === "rack") { goTo(i); opts.onActivate && opts.onActivate(i); return; }
    if (i === s.current && Math.abs(s.pos - i) < 0.2) opts.onActivate && opts.onActivate(i);
    else goTo(i);
  });

  stage.addEventListener("keydown", (e) => {
    if (s.paused) return;
    const fwd = s.layout === "rack" ? ["ArrowRight", "ArrowDown"] : ["ArrowDown", "ArrowRight"];
    const back = s.layout === "rack" ? ["ArrowLeft", "ArrowUp"] : ["ArrowUp", "ArrowLeft"];
    if (fwd.includes(e.key)) { e.preventDefault(); goTo(s.target + 1); }
    else if (back.includes(e.key)) { e.preventDefault(); goTo(s.target - 1); }
    else if (e.key === "PageDown") { e.preventDefault(); goTo(s.target + 8); }
    else if (e.key === "PageUp") { e.preventDefault(); goTo(s.target - 8); }
    else if (e.key === "Home") { e.preventDefault(); goTo(0); }
    else if (e.key === "End") { e.preventDefault(); goTo(s.n - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opts.onActivate && opts.onActivate(s.current); }
  });

  window.addEventListener("resize", () => { if (s.n) { measure(); draw(); } });

  return {
    /* True for a moment after a drag, so the click that ends a swipe isn't taken as a tap */
    get dragging() { return s.suppressClick || !!s.drag; },
    /* Rebuilds for a new list, keeping the position given. */
    set(n, start, layout) {
      s.layout = layout || s.layout;
      stage.dataset.layout = s.layout;
      s.n = n;
      world.innerHTML = ""; s.pool.clear(); s.free = [];
      s.pos = s.target = clamp(start || 0, 0, Math.max(0, n - 1));
      s.current = -1;
      measure(); draw();
    },
    /* Re-renders one record in place (after a cover loads or it's edited). */
    refresh(i) {
      const el = s.pool.get(i);
      if (el) { el.innerHTML = opts.renderItem(i); sizeNode(el, i); el.classList.toggle("on", i === s.current); if (opts.hydrate) opts.hydrate(el); }
    },
    redraw() { if (s.n) draw(); },
    /* Bigger or smaller records (Lights Down pinch). 1 is normal. */
    setZoom(z) { if (Math.abs(z - s.zoom) < 0.001) return; s.zoom = z; if (s.n) { measure(); draw(); } },
    goTo, step(n) { goTo(s.target + n); },
    /* While a record is pulled out, the shelf behind it ignores input. */
    pause(on) { s.paused = !!on; },
    /* Drops a drag in progress (a second finger came down to pinch) and settles on a record. */
    cancelDrag() {
      if (!s.drag) return;
      const moved = s.drag.moved;
      s.drag = null; stage.classList.remove("dragging");
      if (moved) { s.suppressClick = true; setTimeout(() => { s.suppressClick = false; }, 60); }
      goTo(s.pos);
    },
    get index() { return s.current; },
    get count() { return s.n; }
  };
}
