// Mouse, touch and keys on the globe, turned into what they mean.
import { clamp } from './geometry.js';

const CLICK_PX = 4;                     // a press that moves no farther is a click

/**
 * on: {press(), turn(dx, dy) in pixels, giving the degrees a pixel; flick({lat, lon}) in degrees a
 * second; pinch(factor), step(factor) zooms; click(x, y, reach), hover(x, y, reach) or hover()}.
 * x, y are on the canvas, and reach is how near counts, in pixels.
 */
export function watchGestures(canvas, on) {
  const pointers = new Map();
  let moved = 0, apart = 0, flick = { lat: 0, lon: 0, at: 0 };
  const place = event => {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };

  canvas.onpointerdown = event => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, place(event));
    if (pointers.size === 1) moved = 0;
    apart = 0;
    flick = { lat: 0, lon: 0, at: 0 };
    on.press();
  };

  canvas.onpointermove = event => {
    const before = pointers.get(event.pointerId), here = place(event);
    if (!before) {
      if (event.pointerType !== 'touch') on.hover(...here, 14);
      return;
    }
    on.hover();
    pointers.set(event.pointerId, here);
    if (pointers.size > 1) {
      const [a, b] = pointers.values(), now = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (apart) on.pinch(now / apart);
      apart = now;
      moved = Infinity;                 // lifting the fingers is not a click
      return;
    }
    const dx = here[0] - before[0], dy = here[1] - before[1], now = performance.now();
    moved += Math.hypot(dx, dy);
    if (moved <= CLICK_PX) return;
    const perPixel = on.turn(dx, dy), seconds = Math.max(8, now - flick.at) / 1000;
    if (seconds < 0.1) {
      flick.lon += (-dx * perPixel / seconds - flick.lon) * 0.4;
      flick.lat += (dy * perPixel / seconds - flick.lat) * 0.4;
    }
    flick.at = now;
  };

  canvas.onpointerup = canvas.onpointercancel = event => {
    pointers.delete(event.pointerId);
    apart = 0;
    if (event.type !== 'pointerup') return;
    if (moved <= CLICK_PX) on.click(...place(event), event.pointerType === 'touch' ? 22 : 14);
    else if (performance.now() - flick.at < 70) on.flick({ lat: clamp(flick.lat, -160, 160), lon: clamp(flick.lon, -260, 260) });
  };

  canvas.onpointerleave = () => on.hover();

  canvas.onkeydown = event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;         // the browser's own zoom, and so on
    const arrow = { ArrowLeft: [30, 0], ArrowRight: [-30, 0], ArrowUp: [0, 30], ArrowDown: [0, -30] }[event.key];
    if (arrow) {
      event.preventDefault();
      on.turn(...arrow);
    } else if (event.key === '+' || event.key === '=') on.step(1.5);
    else if (event.key === '-') on.step(1 / 1.5);
  };
}
