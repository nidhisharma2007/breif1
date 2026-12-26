(() => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const saveData = Boolean(navigator.connection && navigator.connection.saveData);

  // One-time subtle non-blocking section reveal (never blanks sections or hides hero text)
  const revealTargets = Array.from(
    document.querySelectorAll(
      "#capabilities article, #categories .gallery a, #faq > details",
    ),
  );

  const revealAll = () => {
    revealTargets.forEach((el) => {
      el.classList.remove("br-noir-reveal");
      el.classList.add("is-visible");
      el.style.transitionDelay = "";
    });
  };

  let revealObserver = null;
  if (reducedMotion.matches || !("IntersectionObserver" in window)) {
    revealAll();
  } else {
    revealTargets.forEach((el) => el.classList.add("br-noir-reveal"));
    revealObserver = new IntersectionObserver(
      (entries, observer) => {
        let idx = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          el.style.transitionDelay = `${Math.min(idx * 25, 100)}ms`;
          idx += 1;
          el.classList.add("is-visible");
          observer.unobserve(el);
        }
      },
      { threshold: 0.05, rootMargin: "0px 0px -12px 0px" },
    );
    revealTargets.forEach((el) => revealObserver.observe(el));
  }

  // Hero transparent WebM: muted, autoplay, loop, playsInline; PNG stays visible until video is playing
  // and always acts as fallback on error, offscreen pause, or prefers-reduced-motion.
  const stage = document.querySelector(".br-noir-art-stage");
  const video = document.querySelector(".br-noir-art-video");
  if (!stage || !video) return;

  const src = video.getAttribute("data-src");
  if (!src) return;

  video.muted = true;
  video.loop = true;
  video.playsInline = true;

  let loaded = false;
  let failed = false;
  let heroVisible = true;
  let heroObserver = null;

  const pauseAndShowFallback = () => {
    stage.classList.remove("is-playing");
    try {
      video.pause();
    } catch {
      /* noop */
    }
  };

  const handleFailure = () => {
    failed = true;
    pauseAndShowFallback();
    if (heroObserver) {
      heroObserver.disconnect();
      heroObserver = null;
    }
  };

  const onPlaying = () => {
    if (failed || reducedMotion.matches || !heroVisible || document.visibilityState !== "visible") {
      pauseAndShowFallback();
      return;
    }
    stage.classList.add("is-playing");
  };

  const syncPlayback = () => {
    if (failed || saveData || reducedMotion.matches) {
      pauseAndShowFallback();
      return;
    }
    if (!heroVisible || document.visibilityState !== "visible") {
      try {
        video.pause();
      } catch {
        /* noop */
      }
      return;
    }
    if (!loaded) {
      loaded = true;
      video.autoplay = true;
      video.addEventListener("playing", onPlaying);
      video.addEventListener("error", handleFailure, { once: true });
      video.src = src;
      video.load();
    }
    const p = video.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        if (!stage.classList.contains("is-playing")) pauseAndShowFallback();
      });
    }
  };

  const onVisibility = () => syncPlayback();
  const onReducedMotionChange = (evt) => {
    if (evt.matches) {
      revealAll();
      if (revealObserver) {
        revealObserver.disconnect();
        revealObserver = null;
      }
      pauseAndShowFallback();
    } else {
      syncPlayback();
    }
  };

  document.addEventListener("visibilitychange", onVisibility);
  if (typeof reducedMotion.addEventListener === "function") {
    reducedMotion.addEventListener("change", onReducedMotionChange);
  }

  window.addEventListener(
    "pagehide",
    () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (typeof reducedMotion.removeEventListener === "function") {
        reducedMotion.removeEventListener("change", onReducedMotionChange);
      }
      if (revealObserver) revealObserver.disconnect();
      if (heroObserver) heroObserver.disconnect();
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("error", handleFailure);
    },
    { once: true },
  );

  if ("IntersectionObserver" in window) {
    heroObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        heroVisible = entry.isIntersecting;
        syncPlayback();
      },
      { threshold: 0.15 },
    );
    heroObserver.observe(stage);
  } else {
    syncPlayback();
  }
})();
