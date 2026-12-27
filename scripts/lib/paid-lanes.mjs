// When the lanes that cost money are asked again.
//
// Both AnyAPI lanes cost money per call — X $0.00025 and LinkedIn $0.004, as
// quoted in December 2026 — while letterboxd's RSS is free.
// Neither social feed changes more than a few times a week, so refetching
// them on all twelve of the day's cycles would spend ~$1.50/month re-reading
// identical data. They refresh twice a week instead and carry their items
// forward on every other cycle.
//
// Twice a week is counted in slots, not in clock hours. The cron asks for a
// run every two hours, but GitHub delivers a handful a day at times of its own
// choosing, so a gate that wants the run to START in a given hour goes unmet
// for weeks. A slot opens at the times below and stays open: the first run to
// arrive after it, however late, makes the slot's one attempt.
const ANYAPI_SLOT_UTC_DAYS = new Set([1, 4]); // Monday and Thursday
const ANYAPI_SLOT_UTC_HOUR = 6;

/** The most recent slot to have opened at or before `now`. */
function latestAnyapiSlot(now) {
  const slot = new Date(now);
  slot.setUTCHours(ANYAPI_SLOT_UTC_HOUR, 0, 0, 0);
  while (slot > now || !ANYAPI_SLOT_UTC_DAYS.has(slot.getUTCDay())) {
    slot.setUTCDate(slot.getUTCDate() - 1);
  }
  return slot;
}

/**
 * Whether a paid AnyAPI lane should actually fetch on this cycle: it has not
 * been tried since the latest slot opened. `lastAttempt` is the ISO time the
 * snapshot recorded for that lane. One that is missing, unreadable, or in the
 * future says nothing about this slot, so the lane is due — and trying it
 * writes a good time over the bad one. ANYAPI_ALWAYS=1 forces a fetch, which
 * is what a manual run wants.
 */
export function anyapiDue(env, lastAttempt, now = new Date()) {
  if (env.ANYAPI_ALWAYS === "1") return true;
  const attempted =
    typeof lastAttempt === "string" ? Date.parse(lastAttempt) : Number.NaN;
  if (Number.isNaN(attempted) || attempted > now.getTime()) return true;
  return attempted < latestAnyapiSlot(now).getTime();
}
