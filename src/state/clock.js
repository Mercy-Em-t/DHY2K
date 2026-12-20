export function formatClockTime(date = new Date()) {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  let hours = safeDate.getHours();
  const minutes = safeDate.getMinutes();
  const period = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${period}`;
}

export function createClockController(onTick, intervalMs = 1000) {
  let timerId = null;

  return {
    start() {
      if (timerId !== null) return;
      onTick(formatClockTime(new Date()));
      timerId = setInterval(() => {
        onTick(formatClockTime(new Date()));
      }, intervalMs);
    },
    stop() {
      if (timerId === null) return;
      clearInterval(timerId);
      timerId = null;
    },
    isRunning() {
      return timerId !== null;
    },
  };
}
