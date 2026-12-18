// Zoom and pan for the world maps. Fires `mapview` on the svg after each view change.

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.map-frame').forEach(frame => {
    const svg = frame.querySelector('.world-map');
    const W = Number(svg.dataset.width);
    const H = Number(svg.dataset.height);
    const { x, y, width, height } = svg.viewBox.baseVal;
    const homeBox = { x, y, w: width, h: height };
    const MAX_ZOOM = 12;
    const DRAG_THRESHOLD = 4; // px
    let aspect = W / H; // on screen
    let home = { ...homeBox };
    let view = { ...home };

    const maxWidth = () => Math.min(W, H * aspect);

    function fitHome() {
      const w = Math.min(maxWidth(), Math.max(homeBox.w, homeBox.h * aspect));
      const h = w / aspect;
      return { x: homeBox.x + homeBox.w / 2 - w / 2, y: homeBox.y + homeBox.h / 2 - h / 2, w, h };
    }

    const isHome = () => {
      const eps = W / 1e4;
      return Math.abs(view.x - home.x) < eps && Math.abs(view.y - home.y) < eps && Math.abs(view.w - home.w) < eps;
    };

    function apply() {
      view.w = Math.min(maxWidth(), Math.max(W / MAX_ZOOM, view.w));
      view.h = view.w / aspect;
      view.x = Math.min(Math.max(view.x, 0), W - view.w);
      view.y = Math.min(Math.max(view.y, 0), H - view.h);
      svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
      svg.classList.toggle('zoomed', view.w < W);
      svg.dispatchEvent(new Event('mapview'));
    }

    function reshape() {
      const r = svg.getBoundingClientRect();
      if (!r.width || !r.height) return; // hidden
      const wasHome = isHome();
      aspect = r.width / r.height;
      home = fitHome();
      home.x = Math.min(Math.max(home.x, 0), W - home.w);
      home.y = Math.min(Math.max(home.y, 0), H - home.h);
      if (wasHome) {
        view = { ...home };
      } else {
        const cx = view.x + view.w / 2;
        const cy = view.y + view.h / 2;
        view.h = view.w / aspect;
        view.x = cx - view.w / 2;
        view.y = cy - view.h / 2;
      }
      apply();
    }
    new ResizeObserver(reshape).observe(svg);

    function toMap(clientX, clientY) {
      const r = svg.getBoundingClientRect();
      return [view.x + (clientX - r.left) / r.width * view.w,
              view.y + (clientY - r.top) / r.height * view.h];
    }

    function zoomAt(factor, mx, my) {
      const w = Math.min(maxWidth(), Math.max(W / MAX_ZOOM, view.w / factor));
      const k = w / view.w;
      view = { x: mx - (mx - view.x) * k, y: my - (my - view.y) * k, w, h: w / aspect };
      apply();
    }

    svg.addEventListener('wheel', e => {
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * 0.0015), ...toMap(e.clientX, e.clientY));
    }, { passive: false });

    const pointers = new Map();
    let dragged = false;
    let last = null; // { x, y, dist }

    function gesture() {
      const [a, b] = [...pointers.values()];
      if (!b) return { x: a.x, y: a.y, dist: 0 };
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) };
    }

    svg.addEventListener('pointerdown', e => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY });
      if (pointers.size === 1) dragged = false;
      last = gesture();
    });

    svg.addEventListener('pointermove', e => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX;
      p.y = e.clientY;
      if (!dragged && Math.hypot(p.x - p.startX, p.y - p.startY) < DRAG_THRESHOLD) return;
      if (!dragged) {
        dragged = true;
        svg.classList.add('dragging');
      }
      // Capture only once dragging, so a click still reaches the link.
      if (!svg.hasPointerCapture(e.pointerId)) svg.setPointerCapture(e.pointerId);

      const now = gesture();
      const r = svg.getBoundingClientRect();
      view.x -= (now.x - last.x) / r.width * view.w;
      view.y -= (now.y - last.y) / r.height * view.h;
      if (last.dist && now.dist) {
        zoomAt(now.dist / last.dist, ...toMap(now.x, now.y));
      } else {
        apply();
      }
      last = now;
    });

    function release(e) {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) svg.classList.remove('dragging');
      else last = gesture();
    }
    svg.addEventListener('pointerup', release);
    svg.addEventListener('pointercancel', release);

    // A drag must not open the link it ends on.
    svg.addEventListener('click', e => {
      if (dragged) {
        e.preventDefault();
        dragged = false;
      }
    }, true);
  });
});
