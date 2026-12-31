function greeting(hour) {
  if (hour < 5) return "Good night";

  if (hour < 12) return "Good morning";

  if (hour < 18) return "Good afternoon";

  return "Good evening";
}

/** Keeps the greeting, the date and the clock on the system's time. */
export function initClock(onTime) {
  const clockEl = document.getElementById("start-clock");
  const greetingEl = document.getElementById("start-greeting");
  const dateEl = document.getElementById("start-date");

  let shown = "";

  const tick = () => {
    const now = new Date();
    const time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

    const date = now.toLocaleDateString([], {
      weekday: "long",
      day: "numeric",
      month: "long",
    });

    if (dateEl.textContent !== date) dateEl.textContent = date;

    if (time === shown) return;
    shown = time;
    clockEl.textContent = time;
    clockEl.dateTime = time;
    greetingEl.textContent = `${greeting(now.getHours())}.`;
    onTime(time);
  };

  setInterval(tick, 1000);
  tick();
}
