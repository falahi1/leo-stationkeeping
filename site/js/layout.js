// Where the Earth goes on the page, and how big it is.
const RING = 1.28;                      // a replay's ring is about this many Earth radii at most
const ORBIT = 0.84;                     // a whole high orbit reaches this far, in Earth radii at zoom 1
const DOT = 16;                         // the picked satellite's dot, with its glow
const BAR = 110;                        // the time bar and the gap under it

/**
 * All in pixels.  panelEnd is the right edge of the panel beside the globe, or null when the globe has
 * the whole width.  radius is the Earth's at zoom 1; liveSpot and replaySpot are its middle on the live
 * globe and in a replay, where the whole ring has to fit above the bar.  orbitShare is how far a whole
 * high orbit may reach, in radii: less than usual where the page ends sooner.
 */
export function placeEarth({ width, height, panelEnd }) {
  if (panelEnd === null) {
    const least = Math.min(width, height), radius = least * 0.43, spot = [width / 2, height / 2];
    return { radius, liveSpot: spot, replaySpot: spot, replayZoom: (least / 2 - 9) / (RING * radius), orbitShare: ORBIT };
  }
  const radius = Math.min(height * 0.47, (width - panelEnd) * 0.55);
  const liveSpot = [Math.max(panelEnd + 62 + radius, width * 0.655), height * 0.525];
  // In wide windows the lowest part of an orbit may pass behind the bar, as it always has.
  const room = Math.min(width - liveSpot[0], width < 1280 ? height - BAR - liveSpot[1] : Infinity) - DOT;
  const ring = Math.min((height - 206) / 2, (width - panelEnd - 80) / 2);
  return {
    radius, liveSpot,
    orbitShare: Math.min(ORBIT, room / radius),
    replaySpot: [panelEnd + 40 + (width - panelEnd - 40) / 2, 22 + ring],
    replayZoom: ring / (RING * radius),
  };
}
