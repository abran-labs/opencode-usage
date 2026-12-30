// Runs in the head, before Astro's router reads history. Keep its coordinates
// current even when reload interrupts a scroll before `scrollend`.
(() => {
  if (window.__usageScroll) return;
  window.__usageScroll = true;
  const state = history.state;
  let pending = state && Number.isFinite(state.scrollY)
    ? { x: state.scrollX || 0, y: state.scrollY }
    : null;
  const root = document.documentElement;
  const anchoring = root.style.overflowAnchor;
  const minimum = root.style.minHeight;
  // The footer may arrive in a later HTML chunk. Reserve the previous height
  // so neither scrolling nor Contents mistakes the partial page for its end.
  if (pending) root.style.minHeight = `${Math.max(state.usageScrollHeight || 0, pending.y + innerHeight)}px`;
  if (pending) root.style.overflowAnchor = "none";
  if (pending) history.scrollRestoration = "manual";
  // A reload keeps the exact reading offset, not the URL heading's position.
  // Suppress the browser's parse-time fragment jump; replaceState restores the
  // address without navigating once parsing is finished. Fresh deep links keep
  // their normal anchor behavior because they have no saved coordinates.
  const withoutHash = location.pathname + location.search;
  const fragment = location.hash || (state?.usageScrollHash?.path === withoutHash
    ? state.usageScrollHash.hash
    : "");
  if (pending && fragment) {
    // Keep this in the entry too: another reload can interrupt parsing before
    // the address is restored.
    history.replaceState({
      ...history.state, usageScrollHash: { path: withoutHash, hash: fragment },
    }, "", withoutHash);
    document.addEventListener("DOMContentLoaded", () => {
      const restored = { ...history.state };
      delete restored.usageScrollHash;
      const url = !location.hash && location.pathname + location.search === withoutHash
        ? withoutHash + fragment
        : location.href;
      history.replaceState(restored, "", url);
    }, { once: true });
  }
  let frame = 0;
  let shown = false;
  let observer;
  let contentObserver;
  const save = () => {
    if (pending || !history.state) return;
    const height = root.scrollHeight;
    if (history.state.scrollX === scrollX && history.state.scrollY === scrollY
      && history.state.usageScrollHeight === height) return;
    history.replaceState({ ...history.state, scrollX, scrollY, usageScrollHeight: height }, "");
  };
  const stop = () => {
    if (pending) {
      root.style.overflowAnchor = anchoring;
      root.style.minHeight = minimum;
    }
    pending = null;
    observer?.disconnect();
    contentObserver?.disconnect();
  };
  const restore = () => {
    if (!pending) return;
    window.scrollTo({ left: pending.x, top: pending.y, behavior: "instant" });
    const contentHeight = document.body && Math.max(document.body.scrollHeight, document.body.getBoundingClientRect().bottom + scrollY);
    if (shown && contentHeight >= pending.y + innerHeight - 1
      && Math.abs(scrollY - pending.y) < 1 && Math.abs(scrollX - pending.x) < 1) stop();
    else if (shown && contentHeight < pending.y + innerHeight - 1
      && !document.querySelector("astro-island[ssr],[data-panel-fallback],[data-admin-skeleton],[data-afk-loading]")) {
      // A completed page can genuinely shrink (for example, fewer clients).
      // Release the reservation and let the browser clamp to its real bottom.
      const target = pending;
      stop();
      window.scrollTo({ left: target.x, top: target.y, behavior: "instant" });
      save();
    }
    document.dispatchEvent(new Event("usage:scroll-restored"));
  };
  if (pending) {
    // HTML can arrive in multiple parser chunks. Restore as content arrives,
    // before a rendering opportunity, rather than waiting for the footer.
    contentObserver = new MutationObserver(() => {
      if (document.body) restore();
    });
    contentObserver.observe(document.documentElement, { childList: true, subtree: true });
  }
  addEventListener("scroll", () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      save();
    });
  }, { passive: true });
  // Capture the final offset synchronously, including a reload between frames.
  addEventListener("pagehide", save);
  addEventListener("beforeunload", save);
  // Firefox applies the URL fragment after parsing even with manual scroll
  // restoration. The saved offset wins over that anchor on reload.
  document.addEventListener("DOMContentLoaded", restore, { once: true });
  addEventListener("load", restore, { once: true });
  document.addEventListener("astro:hydrate", restore, true);
  addEventListener("pageshow", () => {
    shown = true;
    restore();
  }, { once: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") save();
  });
  for (const name of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    addEventListener(name, () => {
      if (!pending) return;
      stop();
      save();
    }, { passive: true });
  }
  document.addEventListener("astro:before-preparation", () => {
    stop();
    save();
  });
  document.addEventListener("astro:after-swap", () => {
    document.dispatchEvent(new Event("usage:scroll-restored"));
  });
  document.addEventListener("usage:page-ready", () => {
    restore();
    // A cold client-only panel can be shorter until it mounts. Preserve the
    // target, rather than recording that temporary clamped position as zero.
    if (pending) {
      observer = new ResizeObserver(restore);
      observer.observe(document.body);
    }
    document.dispatchEvent(new Event("usage:scroll-restored"));
  }, { once: true });
})();
