// Two-press confirm: the first press arms, the second within `timeoutMs` confirms. The timer disarms.
export function createArmed(timeoutMs = 3000, setTimer = setTimeout, clearTimer = clearTimeout, onDisarm) {
  let state = 'idle';
  let handle = null;
  const stop = () => { clearTimer(handle); handle = null; state = 'idle'; };
  return {
    get state() { return state; },
    press() {
      if (state === 'armed') { stop(); return 'confirmed'; }
      state = 'armed';
      handle = setTimer(() => { stop(); onDisarm?.(); }, timeoutMs);
      return 'armed';
    },
    disarm: stop,
  };
}
