// Shared presentation only: this never polls YouTube. One deadline-driven
// timeout releases cohorts to both the sidebar and the video; no idle timer.
const GROUP_INTERVAL_MS = 250;
const MAX_TAIL_MS = 2000;
const MIN_ROWS = 4;
const MAX_GROUP_INTERVAL_MS = 500;
const FIRST_INTERVAL_MS = 2000;

export function createLivePresentation({ now, setTimer, clearTimer, canPace, onSlice, maxRows }) {
  let lastReceivedAt = null;
  let pending = null;
  let timer = null;

  function clearTimerIfSet() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function flush(emitFlow = true) {
    clearTimerIfSet();
    if (!pending) return;
    const remaining = pending.items.slice(pending.cursor);
    pending = null;
    if (remaining.length) onSlice(remaining, emitFlow, true);
  }

  function reset({ preserveRows = false } = {}) {
    if (preserveRows) flush(false);
    clearTimerIfSet();
    pending = null;
    lastReceivedAt = null;
  }

  function pump() {
    timer = null;
    if (!pending) return;
    if (!canPace()) {
      flush();
      return;
    }
    const at = now();
    // After a blocked main thread, collapse missed groups into this one.
    const due = Math.min(pending.groups, 1 + Math.floor((at - pending.at) / pending.step));
    if (due > pending.sent) {
      const end = Math.ceil((due * pending.items.length) / pending.groups);
      const slice = pending.items.slice(pending.cursor, end);
      pending.cursor = end;
      pending.sent = due;
      onSlice(slice, true, true);
    }
    if (!pending || pending.sent >= pending.groups) {
      pending = null;
      return;
    }
    timer = setTimer(pump, Math.max(1, pending.at + pending.sent * pending.step - now()));
  }

  function enqueue(items) {
    const at = now();
    const elapsed = lastReceivedAt === null ? FIRST_INTERVAL_MS : at - lastReceivedAt;
    lastReceivedAt = at;
    // A newer batch must not leapfrog an older one or extend its deadline.
    flush();

    // Special messages shouldn't wait behind the ordinary tail. Release up to
    // and including the last one now, in order, then pace any ordinary tail.
    let cut = 0;
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind !== 'normal' && !items[i].deleted) cut = i + 1;
    }
    const remaining = items.length - cut;
    const span = Math.min(MAX_TAIL_MS, Math.max(0, elapsed - GROUP_INTERVAL_MS));
    const groups = Math.min(remaining, 1 + Math.floor(span / GROUP_INTERVAL_MS));
    if (remaining < MIN_ROWS || items.length > maxRows || groups < 2 || !canPace()) {
      onSlice(items, true);
      return;
    }
    if (cut) onSlice(items.slice(0, cut), true, true);
    // Stretch smaller batches a little further instead of doing five quick
    // updates followed by a long pause. Keep large batches close to 250ms.
    const step = Math.min(MAX_GROUP_INTERVAL_MS, Math.floor(span / (groups - 1)));
    pending = { items: items.slice(cut), cursor: 0, sent: 0, groups, step, at };
    pump();
  }

  function updatePending(transform) {
    if (!pending) return;
    for (let i = pending.cursor; i < pending.items.length; i++) {
      pending.items[i] = transform(pending.items[i]);
    }
  }

  return { enqueue, flush, reset, updatePending };
}
