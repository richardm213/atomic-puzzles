export function createPollTask(work, errorMessage, interval) {
  let pending;
  let timer;
  let stopped = false;
  let queued = false;

  function poll(queueIfBusy = false) {
    if (stopped) return;
    if (pending) {
      queued ||= queueIfBusy;
      return;
    }
    pending = Promise.resolve()
      .then(() => work(() => stopped))
      .catch((error) => console.error(errorMessage, error.message))
      .finally(() => {
        pending = undefined;
        if (queued) {
          queued = false;
          poll();
        }
      });
  }

  return {
    poll,
    start() {
      if (stopped || timer) return;
      poll();
      if (interval) timer = setInterval(poll, interval);
    },
    stop() {
      stopped = true;
      clearInterval(timer);
      return pending;
    },
  };
}
