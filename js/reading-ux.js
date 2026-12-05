// 轻量原生交互增强：顶部 2px 阅读进度光条 + 顶栏滚动玻璃深度。
// 零依赖、只改 transform / className，不引发布局重排。

export function mountReadingUx(doc = document, win = window) {
  if (!doc || !doc.body) return null;

  let bar = doc.querySelector(".read-progress");
  if (!bar) {
    bar = doc.createElement("div");
    bar.className = "read-progress";
    bar.setAttribute("aria-hidden", "true");
    doc.body.prepend(bar);
  }

  const nav = doc.querySelector(".site-nav");
  let rafId = 0;

  function compute() {
    rafId = 0;
    const root = doc.documentElement;
    const scrollY = win.scrollY || (root && root.scrollTop) || doc.body.scrollTop || 0;
    const scrollHeight = Math.max(
      (root && root.scrollHeight) || 0,
      doc.body.scrollHeight || 0,
    );
    const viewHeight = win.innerHeight || (root && root.clientHeight) || 0;
    const maxScroll = Math.max(0, scrollHeight - viewHeight);

    if (nav && nav.classList) {
      nav.classList.toggle("scrolled", scrollY > 8);
    }

    if (maxScroll < 80) {
      bar.style.opacity = "0";
      bar.style.transform = "scaleX(0)";
      return;
    }

    const ratio = Math.min(1, Math.max(0, scrollY / maxScroll));
    bar.style.opacity = scrollY > 6 ? "1" : "0";
    bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }

  function schedule() {
    if (rafId) return;
    if (typeof win.requestAnimationFrame === "function") {
      rafId = win.requestAnimationFrame(compute);
    } else {
      compute();
    }
  }

  if (typeof win.addEventListener === "function") {
    win.addEventListener("scroll", schedule, { passive: true });
    win.addEventListener("resize", schedule, { passive: true });
  }
  compute();
  return bar;
}
