// Five deliberate clicks, with no more than two seconds between clicks.
export function createQuickEntry(open, now = Date.now) {
  let clicks = 0, lastClick = 0, pending = false;
  return async () => {
    if (pending) return;
    const time = now();
    clicks = time - lastClick > 2000 ? 1 : clicks + 1;
    lastClick = time;
    if (clicks < 5) return;
    clicks = 0;
    pending = true;
    try { await open(); } finally { pending = false; }
  };
}
