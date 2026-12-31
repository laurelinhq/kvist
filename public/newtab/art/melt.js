export const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);

/**
 * Which figures are on show, and how far one has melted into the other. An
 * interrupted melt never jumps: it turns back, or finishes before the next.
 */
export function createMelt(figure, isStill) {
  let from = figure;
  let to = figure;
  let progress = 1;
  let duration = 1;
  let queued;

  function show(next) {
    from = to = next;
    progress = 1;
    queued = undefined;
  }

  function start(next, ms) {
    queued = undefined;

    if (next === to) return;

    if (isStill()) {
      show(next);
    } else if (progress === 1) {
      from = to;
      to = next;
      progress = 0;
      duration = ms;
    } else if (next === from) {
      [from, to] = [to, from];
      progress = 1 - progress;
      duration = ms;
    } else {
      queued = { next, ms };
    }
  }

  const target = () => queued?.next ?? to;

  return {
    target,
    show,
    start,
    settle: () => show(target()),
    step(ms) {
      progress = Math.min(1, progress + ms / duration);

      if (progress === 1 && queued) start(queued.next, queued.ms);

      return progress < 1;
    },
    figures: () => [from, to],
    amount: () => (from === to ? 1 : ease(progress)),
  };
}
