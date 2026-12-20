const toggle = document.querySelector("[data-motion-toggle]");
const videos = document.querySelectorAll("[data-preview-video]");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

if (toggle && videos.length && "IntersectionObserver" in window) {
  const visible = new Set();
  let enabled = !reducedMotion.matches;

  function syncPlayback() {
    for (const video of videos) {
      if (enabled && visible.has(video) && document.visibilityState === "visible") {
        video.muted = true;
        // If autoplay is blocked, the local poster stays visible.
        video.play().catch(() => {});
      } else {
        video.pause();
      }
    }
    toggle.textContent = enabled ? "Pause animations" : "Play animations";
  }

  const observer = new IntersectionObserver((entries) => {
    for (const { target, intersectionRatio } of entries) {
      if (intersectionRatio >= 0.25) visible.add(target);
      else visible.delete(target);
    }
    syncPlayback();
  }, { threshold: 0.25 });

  toggle.addEventListener("click", () => {
    enabled = !enabled;
    syncPlayback();
  });
  reducedMotion.addEventListener("change", (event) => {
    enabled = !event.matches;
    syncPlayback();
  });
  document.addEventListener("visibilitychange", syncPlayback);

  toggle.hidden = false;
  for (const video of videos) observer.observe(video);
  syncPlayback();
}
