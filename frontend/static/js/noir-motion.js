(() => {
  const reducedMotion =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : { matches: false, addEventListener() {}, removeEventListener() {} };
  const saveData = Boolean(
    typeof navigator !== "undefined" &&
      navigator.connection &&
      navigator.connection.saveData,
  );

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
  if (reducedMotion.matches || typeof IntersectionObserver !== "function") {
    revealAll();
  } else {
    try {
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
    } catch {
      revealAll();
      revealObserver = null;
    }
  }

  // Hero transparent WebM (VP9 alpha): Safari/WebKit cannot reliably composite VP9 alpha
  // transparency (playing the video with opaque black rectangles), and no HEVC-alpha asset
  // exists in this project. Keep the crisp transparent PNG with subtle CSS float on Safari/WebKit,
  // and progressively enhance Chrome/Edge/Firefox/etc. only after confirming valid transparent frames.
  const stage = document.querySelector(".br-noir-art-stage");
  const art = document.querySelector(".br-noir-hero-art");
  const video = document.querySelector(".br-noir-art-video");
  if (!stage || !video) return;

  const src = video.getAttribute("data-src");
  if (!src) return;

  const isSafariOrWebKit = () => {
    const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
    const vendor = (typeof navigator !== "undefined" && navigator.vendor) || "";
    const isIOS = /iP(hone|ad|od)/i.test(ua);
    const isIPadOS =
      /Macintosh/i.test(ua) &&
      typeof navigator !== "undefined" &&
      typeof navigator.maxTouchPoints === "number" &&
      navigator.maxTouchPoints > 1;
    // All iOS/iPadOS browsers use WebKit; desktop Safari identifies as Apple + Safari without Chromium/Edge/Firefox.
    if (isIOS || isIPadOS) return true;
    const isChromiumLike = /Chrome|Chromium|CriOS|Edg\/|EdgiOS|OPR\/|OPiOS|Brave|Vivaldi|SamsungBrowser/i.test(ua);
    const isFirefox = /Firefox\/|FxiOS/i.test(ua);
    const isAppleSafari =
      (/Apple/i.test(vendor) && /Safari/i.test(ua) && !isChromiumLike && !isFirefox) ||
      (/AppleWebKit/i.test(ua) && /Version\//i.test(ua) && !isChromiumLike && !isFirefox);
    return isAppleSafari;
  };

  const canAttemptWebMAlpha = () => {
    if (isSafariOrWebKit()) return false;
    if (typeof video.canPlayType !== "function") return false;
    const vp9Support = video.canPlayType('video/webm; codecs="vp9"');
    return vp9Support === "probably" || vp9Support === "maybe";
  };

  const setStaticFloat = (enabled) => {
    const active = Boolean(enabled && !reducedMotion.matches);
    stage.classList.toggle("is-static-float", active);
    if (art) art.classList.toggle("is-static-float", active);
  };

  const enterPermanentFallback = () => {
    stage.classList.remove("is-playing");
    stage.classList.add("is-fallback");
    setStaticFloat(true);
    try {
      video.pause();
      if (video.hasAttribute("src")) {
        video.removeAttribute("src");
        video.load();
      }
    } catch {
      /* noop */
    }
  };

  // Detect unexpected opaque black VP9 rendering by sampling the 4 outer corners of a decoded frame.
  const hasOpaqueBlackBackground = () => {
    try {
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return false;
      const sampleSize = 16;
      const canvas = document.createElement("canvas");
      canvas.width = sampleSize;
      canvas.height = sampleSize;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return false;
      ctx.clearRect(0, 0, sampleSize, sampleSize);
      ctx.drawImage(video, 0, 0, sampleSize, sampleSize);
      const corners = [
        ctx.getImageData(0, 0, 1, 1).data,
        ctx.getImageData(sampleSize - 1, 0, 1, 1).data,
        ctx.getImageData(0, sampleSize - 1, 1, 1).data,
        ctx.getImageData(sampleSize - 1, sampleSize - 1, 1, 1).data,
      ];
      return corners.every(
        (px) => px[3] >= 250 && px[0] <= 10 && px[1] <= 10 && px[2] <= 10,
      );
    } catch {
      // Blocked canvas readback (e.g. strict privacy/Incognito fingerprinting protection) must not kill video.
      return false;
    }
  };

  if (!canAttemptWebMAlpha()) {
    enterPermanentFallback();
    if (typeof reducedMotion.addEventListener === "function") {
      reducedMotion.addEventListener("change", (evt) => {
        if (evt.matches) {
          revealAll();
          if (revealObserver) {
            revealObserver.disconnect();
            revealObserver = null;
          }
        }
        setStaticFloat(!evt.matches);
      });
    }
    return;
  }

  video.muted = true;
  video.defaultMuted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = "metadata";
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");

  let loaded = false;
  let failed = false;
  let alphaVerified = false;
  let opaqueBlackHits = 0;
  let heroVisible = true;
  let heroObserver = null;
  let frameCallbackId = null;
  let recheckTimer = null;

  const clearTimers = () => {
    if (
      frameCallbackId !== null &&
      typeof video.cancelVideoFrameCallback === "function"
    ) {
      try {
        video.cancelVideoFrameCallback(frameCallbackId);
      } catch {
        /* noop */
      }
      frameCallbackId = null;
    }
    if (recheckTimer !== null) {
      clearTimeout(recheckTimer);
      recheckTimer = null;
    }
  };

  const pauseAndShowFallback = (keepFloat = false) => {
    clearTimers();
    stage.classList.remove("is-playing");
    setStaticFloat(keepFloat);
    try {
      video.pause();
    } catch {
      /* noop */
    }
  };

  const handleFailure = () => {
    failed = true;
    clearTimers();
    if (heroObserver) {
      heroObserver.disconnect();
      heroObserver = null;
    }
    enterPermanentFallback();
  };

  const revealIfValidFrame = () => {
    if (
      failed ||
      reducedMotion.matches ||
      !heroVisible ||
      document.visibilityState !== "visible"
    ) {
      pauseAndShowFallback(false);
      return;
    }
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    if (!alphaVerified) {
      if (hasOpaqueBlackBackground()) {
        opaqueBlackHits += 1;
        // Require two consecutive opaque-black reads to avoid cold-start Incognito decode race conditions.
        if (opaqueBlackHits >= 2) {
          handleFailure();
          return;
        }
        if (recheckTimer === null) {
          recheckTimer = setTimeout(() => {
            recheckTimer = null;
            revealIfValidFrame();
          }, 120);
        }
        return;
      }
      alphaVerified = true;
    }
    setStaticFloat(false);
    stage.classList.remove("is-fallback");
    stage.classList.add("is-playing");
  };

  const onPlaying = () => {
    if (failed) return;
    if (typeof video.requestVideoFrameCallback === "function") {
      clearTimers();
      frameCallbackId = video.requestVideoFrameCallback(() => {
        frameCallbackId = null;
        revealIfValidFrame();
      });
    } else {
      revealIfValidFrame();
    }
  };

  const syncPlayback = () => {
    if (failed) {
      enterPermanentFallback();
      return;
    }
    if (reducedMotion.matches) {
      pauseAndShowFallback(false);
      return;
    }
    if (saveData) {
      pauseAndShowFallback(true);
      return;
    }
    if (!heroVisible || document.visibilityState !== "visible") {
      pauseAndShowFallback(false);
      return;
    }
    if (!loaded) {
      loaded = true;
      video.autoplay = true;
      video.addEventListener("playing", onPlaying);
      video.addEventListener("loadeddata", revealIfValidFrame);
      video.addEventListener("error", handleFailure, { once: true });
      video.src = src;
      try {
        video.load();
      } catch {
        handleFailure();
        return;
      }
    }
    try {
      const p = video.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          if (!stage.classList.contains("is-playing")) {
            pauseAndShowFallback(true);
          }
        });
      }
    } catch {
      if (!stage.classList.contains("is-playing")) {
        pauseAndShowFallback(true);
      }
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
      pauseAndShowFallback(false);
    } else {
      syncPlayback();
    }
  };
  const onPageShow = () => {
    if (!failed) {
      heroVisible = true;
      syncPlayback();
    }
  };
  const onPageHide = (evt) => {
    clearTimers();
    try {
      video.pause();
    } catch {
      /* noop */
    }
    // Preserve observers & listeners across bfcache navigations so returning via Back keeps animations alive.
    if (evt && evt.persisted) return;
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pageshow", onPageShow);
    window.removeEventListener("pagehide", onPageHide);
    if (typeof reducedMotion.removeEventListener === "function") {
      reducedMotion.removeEventListener("change", onReducedMotionChange);
    }
    if (revealObserver) revealObserver.disconnect();
    if (heroObserver) heroObserver.disconnect();
    video.removeEventListener("playing", onPlaying);
    video.removeEventListener("loadeddata", revealIfValidFrame);
    video.removeEventListener("error", handleFailure);
  };

  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("pagehide", onPageHide);
  if (typeof reducedMotion.addEventListener === "function") {
    reducedMotion.addEventListener("change", onReducedMotionChange);
  }

  if (typeof IntersectionObserver === "function") {
    try {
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
    } catch {
      syncPlayback();
    }
  } else {
    syncPlayback();
  }
})();
