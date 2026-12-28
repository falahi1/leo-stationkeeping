// A history being played, drawn over the Earth: a ring whose radius is the tracked height, stretched.
import { eastNorth, EARTH_KM, TURN_DEG_MIN } from './geometry.js';
import { heightAt } from './heights.js';
import { drawDot, drawLabel, drawPath, HOT, labelFont } from './sky.js';

const TRAIL_STEPS = 320, TRAIL_OF = 480;        // the bright trail covers two thirds of the dates
const FLASH_S = 0.7;                            // a circle opens round the satellite after a lift

/** turnedMin: how many minutes the Earth has turned since the replay began. */
export function drawRing(ctx, camera, replay, { turnedMin, opacity, width }) {
  const { plane, piece, free } = replay;
  const [east, north] = eastNorth(plane.lat, plane.lon - TURN_DEG_MIN * turnedMin);
  const point = (angle, radius) => [0, 1, 2].map(i => (Math.cos(angle) * east[i] + Math.sin(angle) * north[i]) * radius * EARTH_KM);
  const onDay = day => point(replay.angle(day), replay.radius(heightAt(piece, day)));
  ctx.globalAlpha = opacity;
  ctx.lineCap = ctx.lineJoin = 'round';

  // The height at the start, all the way round.
  const startRadius = replay.radius(piece.h[0]);
  const circle = Array.from({ length: 181 }, (_, i) => point(i * Math.PI / 90, startRadius));
  if (free) {
    ctx.strokeStyle = 'rgba(255, 255, 255, .55)';
    ctx.lineWidth = 3;
    drawPath(ctx, camera, circle);
  }
  ctx.setLineDash([2, 6]);
  ctx.strokeStyle = '#5d6672';
  ctx.lineWidth = 1.6;
  drawPath(ctx, camera, circle);
  ctx.setLineDash([]);

  // Where it has been, in short pieces that fade with age.
  const step = (replay.to - replay.from) / TRAIL_OF;
  ctx.strokeStyle = HOT;
  ctx.lineCap = 'butt';
  for (let j = TRAIL_STEPS; j > 0; j -= 5) {
    if (replay.day - (j - 5) * step <= replay.from) continue;
    const recent = 1 - (j - 5) / TRAIL_STEPS;
    ctx.globalAlpha = opacity * recent ** 1.3;
    ctx.lineWidth = 1 + 2.6 * recent;
    drawPath(ctx, camera, [0, 1, 2, 3, 4, 5].map(k => onDay(Math.max(replay.from, replay.day - (j - k) * step))));
  }
  ctx.globalAlpha = opacity;
  ctx.lineCap = 'round';

  const angle = replay.angle(replay.day), spot = camera.project(onDay(replay.day)), ground = camera.project(point(angle, 1));
  if (spot.seen) {
    if (ground.seen || !free) {
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ground.x, ground.y);
      ctx.lineTo(spot.x, spot.y);
      ctx.stroke();
    }
    for (const lift of piece.lifts) {
      const age = (replay.day - lift) / replay.speed / FLASH_S;
      if (age < 0 || age >= 1) continue;
      ctx.globalAlpha = opacity * (1 - age);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, 9 + 34 * (1 - (1 - age) ** 3), 0, 7);
      ctx.stroke();
    }
    ctx.globalAlpha = opacity;
    drawDot(ctx, spot, 7.5, HOT, '#fff', 2.5);
  }
  if (!free) {
    const text = width < 600 ? 'Start' : 'Height at the start', away = Math.SQRT1_2 * (startRadius * EARTH_KM * camera.scale + 7);
    ctx.font = labelFont(false);
    drawLabel(ctx, text, Math.min(camera.x + away, width - ctx.measureText(text).width - 6), camera.y + away + 8);
  }
  ctx.globalAlpha = 1;
}
