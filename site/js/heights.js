// Reading a height history: {t, h, lifts}, as in heights/<id>.json.

/** The height on a day, straight between the points and held at the ends. */
export function heightAt({ t, h }, day) {
  if (day <= t[0]) return h[0];
  if (day >= t.at(-1)) return h.at(-1);
  let low = 0, high = t.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (t[middle] >= day) high = middle; else low = middle;
  }
  return h[low] + (day - t[low]) / (t[high] - t[low]) * (h[high] - h[low]);
}

/** The part between two days, with a point at each.  Its lifts are only the days. */
export function cut(history, from, to) {
  const inside = history.t.map((_, i) => i).filter(i => history.t[i] > from && history.t[i] < to);
  return {
    t: [from, ...inside.map(i => history.t[i]), to],
    h: [heightAt(history, from), ...inside.map(i => history.h[i]), heightAt(history, to)],
    lifts: history.lifts.map(([day]) => day).filter(day => day > from && day <= to),
  };
}
