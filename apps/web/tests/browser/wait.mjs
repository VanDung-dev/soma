export async function frames(count = 2) {
  let timestamp;
  for (let i = 0; i < count; i++) timestamp = await new Promise(requestAnimationFrame);
  return timestamp;
}

export async function waitFor(check, message, limit = 600) {
  for (let frame = 0; frame < limit; frame++) {
    const result = check();
    if (result) return result;
    await frames(1);
  }
  throw Error(message);
}

export async function withDeadline(promise, message, milliseconds = 20000) {
  const signal = AbortSignal.timeout(milliseconds);
  let onAbort;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      onAbort = () => reject(Error(typeof message === 'function' ? message() : message));
      signal.addEventListener('abort', onAbort, { once: true });
    })]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

export function runTimers(action, elapsed) {
  const schedule = window.setTimeout, cancel = window.clearTimeout;
  const timers = new Map();
  let now = 0, nextId = -1;
  window.setTimeout = (callback, delay = 0, ...args) => {
    const id = nextId--;
    timers.set(id, { due: now + delay, callback: () => callback(...args) });
    return id;
  };
  window.clearTimeout = id => { if (!timers.delete(id)) cancel.call(window, id); };
  try {
    action();
    while (timers.size) {
      const [id, timer] = [...timers].sort((a, b) => a[1].due - b[1].due)[0];
      if (timer.due > elapsed) break;
      timers.delete(id);
      now = timer.due;
      timer.callback();
    }
    if (timers.size) throw Error('A simulated timer was left pending');
  } finally {
    window.setTimeout = schedule;
    window.clearTimeout = cancel;
  }
}

export async function holdWithoutAction(canvas, point, button, selector) {
  const capture = canvas.setPointerCapture;
  const mouseButton = button === 'right' ? 2 : 0;
  const event = { pointerId: 999, pointerType: 'mouse', button: mouseButton,
    clientX: point.x, clientY: point.y, bubbles: true };
  canvas.setPointerCapture = () => {};
  try {
    runTimers(() => canvas.dispatchEvent(new PointerEvent('pointerdown', {
      ...event, buttons: mouseButton === 2 ? 2 : 1,
    })), 1100);
    await frames();
    return document.querySelectorAll(selector).length;
  } finally {
    canvas.dispatchEvent(new PointerEvent('pointerup', event));
    canvas.setPointerCapture = capture;
  }
}

export async function settleViewer(viewer) {
  await frames();
  await waitFor(() => {
    const now = document.timeline.currentTime;
    if (now === null) return false;
    const camera = viewer.advance_camera(now);
    const reconstruction = viewer.advance_reconstruction(now);
    const explosion = viewer.explosion_active() && viewer.render_study_explosion(now);
    return !camera && !reconstruction && !explosion;
  }, 'Viewer animation did not finish');
  await frames();
}

let measurementId = 0;
export function measureWork() {
  const name = `browser-check-${measurementId++}`;
  const start = `${name}-start`, end = `${name}-end`;
  performance.mark(start);
  return () => {
    performance.mark(end);
    const duration = performance.measure(name, start, end).duration;
    performance.clearMarks(start);
    performance.clearMarks(end);
    performance.clearMeasures(name);
    return duration;
  };
}
