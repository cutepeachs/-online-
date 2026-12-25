/* Local-calendar period keys used by quests and settlement. */
(() => {
  const dateKey = date => {
    const d = date instanceof Date ? date : new Date(date);
    const pad = value => String(value).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  function keys(date = new Date()) {
    const current = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const monday = new Date(current);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return { date: dateKey(current), week: `W-${dateKey(monday)}`, month: dateKey(current).slice(0, 7) };
  }
  function settle(state, date = new Date()) {
    const previous = state.calendar || {}, current = keys(date);
    const changed = previous.date !== current.date || previous.week !== current.week || previous.month !== current.month;
    state.calendar = current;
    return { changed, previous, current };
  }
  window.EarthCalendar = { dateKey, keys, settle, today: () => dateKey(new Date()) };
})();
