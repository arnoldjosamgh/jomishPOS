/* ============================================================================
   JomishPOS — Liquid Glass Spring Pill Engine
   Drives the crystal floating indicator with damped spring velocity stretch
   and zero idle GPU usage (stops rAF loop immediately once settled).
   ============================================================================ */
(function () {
  "use strict";

  const SPRING_STIFFNESS = 340;
  const SPRING_DAMPING = 26;
  const STRETCH_FACTOR = 0.00055; // Subtle horizontal velocity stretch
  const MAX_STRETCH = 0.14;

  const docks = new WeakMap();

  function isVisible(el) {
    if (!el || el.classList.contains("hidden") || el.hidden) return false;
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && el.offsetWidth > 0;
  }

  function getButtons(dock) {
    return Array.from(dock.children).filter(
      (el) => el.tagName === "BUTTON" && isVisible(el)
    );
  }

  function getActiveButton(dock) {
    const btns = getButtons(dock);
    return btns.find((b) => b.classList.contains("active")) || null;
  }

  function setupDock(dock) {
    if (!dock || docks.has(dock)) return;

    let pill = dock.querySelector(":scope > .lg-pill");
    if (!pill) {
      pill = document.createElement("span");
      pill.className = "lg-pill";
      pill.setAttribute("aria-hidden", "true");
      dock.insertBefore(pill, dock.firstChild);
    }

    const state = {
      dock,
      pill,
      x: 0,
      w: 0,
      vx: 0,
      vw: 0,
      targetX: 0,
      targetW: 0,
      initialized: false,
      rafId: 0,
      lastTime: 0,
    };
    docks.set(dock, state);

    function applyGeometry(x, w, stretchX) {
      const sy = stretchX > 0 ? 1 - stretchX * 0.25 : 1;
      const sx = 1 + stretchX;
      pill.style.width = `${Math.max(0, w).toFixed(2)}px`;
      pill.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    }

    function stopRaf() {
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = 0;
      }
    }

    function step(now) {
      const dt = Math.min(0.032, Math.max(0.004, (now - state.lastTime) / 1000 || 0.016));
      state.lastTime = now;

      const ax = (state.targetX - state.x) * SPRING_STIFFNESS - state.vx * SPRING_DAMPING;
      const aw = (state.targetW - state.w) * SPRING_STIFFNESS - state.vw * SPRING_DAMPING;

      state.vx += ax * dt;
      state.vw += aw * dt;
      state.x += state.vx * dt;
      state.w += state.vw * dt;

      const speed = Math.abs(state.vx);
      const stretch = Math.min(MAX_STRETCH, speed * STRETCH_FACTOR);
      applyGeometry(state.x, state.w, stretch);

      const settled =
        Math.abs(state.targetX - state.x) < 0.25 &&
        Math.abs(state.targetW - state.w) < 0.25 &&
        Math.abs(state.vx) < 1.5 &&
        Math.abs(state.vw) < 1.5;

      if (settled) {
        state.x = state.targetX;
        state.w = state.targetW;
        state.vx = 0;
        state.vw = 0;
        applyGeometry(state.x, state.w, 0);
        state.rafId = 0; // Zero idle GPU overhead once settled
        return;
      }

      state.rafId = requestAnimationFrame(step);
    }

    function sync(immediate = false) {
      const active = getActiveButton(dock);
      if (!active || dock.offsetParent === null) {
        if (!active) pill.style.opacity = "0";
        return;
      }

      const targetX = active.offsetLeft;
      const targetW = active.offsetWidth;
      if (targetW <= 0) return;

      const tone = active.getAttribute("data-lg-tone") || "";
      if (tone) pill.setAttribute("data-tone", tone);
      else pill.removeAttribute("data-tone");

      pill.style.opacity = "1";
      state.targetX = targetX;
      state.targetW = targetW;

      if (!state.initialized || immediate) {
        stopRaf();
        state.x = targetX;
        state.w = targetW;
        state.vx = 0;
        state.vw = 0;
        state.initialized = true;
        applyGeometry(state.x, state.w, 0);
        return;
      }

      // Horizontally keep active tab visible inside scrollable docks WITHOUT
      // scrolling ancestor containers vertically (scrollIntoView can push views down).
      if (dock.scrollWidth > dock.clientWidth + 2) {
        const leftEdge = active.offsetLeft - 8;
        const rightEdge = active.offsetLeft + active.offsetWidth + 8;
        if (leftEdge < dock.scrollLeft) {
          dock.scrollTo({ left: Math.max(0, leftEdge), behavior: "smooth" });
        } else if (rightEdge > dock.scrollLeft + dock.clientWidth) {
          dock.scrollTo({ left: rightEdge - dock.clientWidth, behavior: "smooth" });
        }
      }

      if (!state.rafId) {
        state.lastTime = performance.now();
        state.rafId = requestAnimationFrame(step);
      }
    }

    state.sync = sync;

    // Interactive crystal specular glint following cursor/pointer inside dock
    dock.addEventListener("pointermove", (e) => {
      const rect = dock.getBoundingClientRect();
      if (!rect.width) return;
      const mx = (((e.clientX - rect.left) / rect.width) * 100).toFixed(1) + "%";
      const my = (((e.clientY - rect.top) / rect.height) * 100).toFixed(1) + "%";
      dock.style.setProperty("--lg-mx", mx);
      dock.style.setProperty("--lg-my", my);
    });

    // Automatically re-sync whenever classes (.active/.hidden) or inline display styles change
    const mo = new MutationObserver(() => {
      sync(false);
    });
    mo.observe(dock, {
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden"],
      childList: true,
    });

    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(() => sync(true));
      ro.observe(dock);
    }

    // Also sync on tab clicks immediately
    dock.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (btn && btn.parentElement === dock) {
        requestAnimationFrame(() => sync(false));
      }
    });

    requestAnimationFrame(() => sync(true));
  }

  function boot() {
    document.querySelectorAll(".lg-dock").forEach(setupDock);
  }

  function syncAll(immediate = false) {
    document.querySelectorAll(".lg-dock").forEach((dock) => {
      setupDock(dock);
      const st = docks.get(dock);
      if (st && st.sync) st.sync(immediate);
    });
  }

  window.LiquidGlass = { boot, sync: syncAll };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  window.addEventListener("resize", () => syncAll(true));
})();
