// The satellites and their paths, drawn over the Earth.
import { clamp, EARTH_KM, scale, size, turnZ, TURN_DEG_MIN } from './geometry.js';
import { LAST_MIN, LEAD_MIN } from './positions.js';
import { FAR, LOW, WEBB } from './satellites.js';

export const HOT = '#ff6a33';
const FONT = '"Hanken Grotesk", system-ui, sans-serif';
const SLATE = '#465264', MOON_GREY = '#7c8591';
const AHEAD_MIN = 60, TAIL_MIN = 2;

/** A line through points in space, broken where the Earth hides it. */
export function drawPath(ctx, camera, points) {
  ctx.beginPath();
  let drawing = false;
  for (const p of points) {
    const at = p && camera.project(p);
    if (!at?.seen) { drawing = false; continue; }
    if (drawing) ctx.lineTo(at.x, at.y); else ctx.moveTo(at.x, at.y);
    drawing = true;
  }
  ctx.stroke();
}

export function drawDot(ctx, { x, y }, radius, fill, edge, width) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 7);
  ctx.fillStyle = fill;
  ctx.fill();
  if (!edge) return;
  ctx.strokeStyle = edge;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Text with a pale edge, so that it can be read on anything; white with a dark edge over the Earth. */
export function drawLabel(ctx, text, x, y, { white = false } = {}) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = white ? 'rgba(8, 16, 32, .6)' : 'rgba(255, 255, 255, .95)';
  ctx.lineWidth = white ? 3 : 4;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = white ? '#fff' : '#14171c';
  ctx.fillText(text, x, y);
}
export const labelFont = big => `${big ? '600 17px' : '500 14.5px'} ${FONT}`;

/**
 * view: {camera, width, height, minute, opacity, satellites, strengths, picked, hovered, positions,
 * lapOf(satellite), moonLap}.  strengths[i] is how far satellite i has faded in; picked is a satellite
 * or null; hovered an id or null; smaller is under 1 where whole orbits are drawn smaller to fit.  Gives {hits: [{x, y, id}], tip}: what can be clicked, and where the hovered one is.
 */
export function drawSky(ctx, view) {
  const { camera, minute, opacity, satellites, strengths, picked, hovered, positions } = view, { zoom } = camera;
  const at = (id, m = minute) => positions.at(id, m);
  const place = picked && at(picked.id), tiny = EARTH_KM * camera.scale < 5;
  ctx.lineCap = 'round';
  ctx.globalAlpha = opacity;
  if (tiny) drawDot(ctx, camera, 4.5, '#2f6fb5');

  const drawLap = (lap, colour, width, dashes = []) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.setLineDash(dashes);
    drawPath(ctx, camera, lap.map(p => turnZ(p, -TURN_DEG_MIN * minute)));
    ctx.setLineDash([]);
  };
  if (place && picked.group === LOW) drawTrail(ctx, view, place);
  else if (place) {
    ctx.globalAlpha = 0.75 * opacity;
    drawLap(view.lapOf(picked), HOT, 2);
  }

  const moon = at('moon'), moonStrength = moon ? clamp((0.07 - zoom) / 0.03, 0, 1) : 0;
  if (moonStrength > 0) {
    ctx.globalAlpha = moonStrength * opacity;
    drawLap(view.moonLap, MOON_GREY, 1.3, [2, 6]);
    drawDot(ctx, camera.project(moon), 3.5, MOON_GREY);
  }

  const hits = [], labels = [];
  let tip = null;
  satellites.forEach((s, i) => {
    if (s === picked || strengths[i] < 0.02) return;
    const strength = strengths[i] * strengthAt(zoom, s, view.smaller);
    if (strength < 0.02) return;
    const p = at(s.id), spot = p && camera.project(p);
    if (!spot?.seen || spot.x < 0 || spot.y < 0 || spot.x > view.width || spot.y > view.height) return;
    const speck = s.group === LOW && zoom < 0.5, hot = s.id === hovered, famous = s.family === 'Well known' || s.family === 'Higher';
    if (strength > 0.4 && !(speck && zoom < 0.35)) hits.push({ x: spot.x, y: spot.y, id: s.id });
    if (hot) tip = spot;
    else if (famous && strength > 0.5 && (s.group === LOW ? zoom > 1.7 : zoom > 0.06 || s.group === FAR)) labels.push({ text: s.name, ...spot });
    ctx.globalAlpha = opacity * strength;
    if (s.group !== LOW || speck) {
      drawDot(ctx, spot, hot ? 6 : speck ? 1.1 : famous ? 3.2 : 1.9, spot.over ? '#fff' : speck ? '#8a94a3' : SLATE);
      return;
    }
    const before = at(s.id, minute - TAIL_MIN), rgb = spot.over ? '255, 255, 255' : '30, 38, 50';
    drawTail(ctx, before && camera.project(before), spot, rgb, famous);
    drawDot(ctx, spot, hot ? 6.5 : famous ? 3.8 : 2.2, `rgb(${rgb})`, spot.over ? 'rgba(8, 16, 32, .55)' : 'rgba(255, 255, 255, .9)', 0.9);
  });

  ctx.globalAlpha = opacity;
  const label = (text, spot, big = false) => {
    ctx.font = labelFont(big);
    const width = ctx.measureText(text).width, gap = big ? 17 : 11;
    const x = spot.x + width + gap + 6 > view.width ? spot.x - width - gap : spot.x + gap;
    drawLabel(ctx, text, x, spot.y + 5, { white: spot.over && zoom > 0.5 });
  };
  const pickedSpot = place && camera.project(place);
  drawLabels(labels, pickedSpot?.seen ? { ...pickedSpot, text: picked.name } : null, view.width, label);
  if (tiny) label('Earth', { x: camera.x, y: camera.y + 16 });
  if (moonStrength > 0.5) label('Moon', { ...camera.project(moon), over: false });

  if (pickedSpot?.seen) {
    const ground = camera.project(scale(place, EARTH_KM / size(place)));
    if (ground.seen || tiny) {                  // a line down to the place it is above
      ctx.strokeStyle = HOT;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ground.x, ground.y);
      ctx.lineTo(pickedSpot.x, pickedSpot.y);
      ctx.stroke();
    }
    drawDot(ctx, pickedSpot, 16, 'rgba(255, 106, 51, .24)');
    drawDot(ctx, pickedSpot, 7.5, HOT, '#fff', 2.5);
    label(picked.name, { ...pickedSpot, y: pickedSpot.y - 9 }, true);
  }
  ctx.globalAlpha = 1;
  return { hits, tip };
}

// Higher satellites come in as the view goes out.  All but Webb go again when they would be one blob.
function strengthAt(zoom, { id, group }, smaller) {
  const near = group === LOW ? 1 : clamp((0.5 - zoom) / 0.2, 0, 1);
  const far = id === WEBB ? 1 : group === FAR ? clamp((zoom / smaller - 0.008) / 0.01, 0, 1) : clamp((zoom / smaller - 0.02) / 0.03, 0, 1);
  return near * far;
}

// Dotted where the picked satellite is going, and bright where it has just been.
function drawTrail(ctx, { camera, positions, picked, minute, opacity }, place) {
  const points = (from, to) => {
    const found = [];
    for (let m = Math.max(-LEAD_MIN, from); m <= Math.min(LAST_MIN, to); m += 0.5) found.push(positions.at(picked.id, m));
    return found;
  };
  ctx.strokeStyle = HOT;
  ctx.globalAlpha = 0.85 * opacity;
  ctx.lineWidth = 2;
  ctx.setLineDash([1, 6]);
  drawPath(ctx, camera, [place, ...points(minute, minute + AHEAD_MIN)]);
  ctx.setLineDash([]);
  const behind = [...points(minute - LEAD_MIN, minute), place].map(p => p && camera.project(p));
  for (let i = 1; i < behind.length; i++) {
    const [a, b] = [behind[i - 1], behind[i]], bright = i / behind.length;
    if (!a?.seen || !b?.seen) continue;
    ctx.globalAlpha = bright * bright * opacity;
    ctx.lineWidth = 1 + 2.4 * bright;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

function drawTail(ctx, before, spot, rgb, famous) {
  if (!before?.seen || before.over !== spot.over) return;
  const fade = ctx.createLinearGradient(before.x, before.y, spot.x, spot.y);
  fade.addColorStop(0, `rgba(${rgb}, 0)`);
  fade.addColorStop(1, `rgba(${rgb}, ${famous ? 0.8 : 0.55})`);
  ctx.strokeStyle = fade;
  ctx.lineWidth = famous ? 1.8 : 1.2;
  ctx.beginPath();
  ctx.moveTo(before.x, before.y);
  ctx.lineTo(spot.x, spot.y);
  ctx.stroke();
}

// Names that would lie over one another, or over the picked one's, are left out.
function drawLabels(labels, picked, width, label) {
  const taken = picked ? [[picked.x - 20, picked.y - 24, picked.x + 30 + picked.text.length * 10, picked.y + 14]] : [];
  for (const spot of labels) {
    const wide = spot.text.length * 7.6 + 16, left = spot.x + wide + 6 > width ? spot.x - wide : spot.x;
    const box = [left, spot.y - 10, left + wide, spot.y + 10];
    if (taken.some(t => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
    taken.push(box);
    label(spot.text, spot);
  }
}
