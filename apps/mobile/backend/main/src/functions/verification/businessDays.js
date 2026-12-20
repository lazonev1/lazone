// Business days in Benin: Monday to Friday, in Benin time (UTC+1 all year, no
// daylight saving). Public holidays aren't excluded yet; that's an open question
// in docs/provider-verification.md.
const BENIN_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function isWeekend(beninShiftedMs) {
  const day = new Date(beninShiftedMs).getUTCDay();
  return day === 0 || day === 6;
}

// Returns the moment `count` business days after `date`, at the same Benin
// clock time. From a weekend, counting starts on Monday.
function addBusinessDays(date, count) {
  if (!Number.isInteger(count) || count < 0) throw new Error('count must be a non-negative integer');
  let shifted = date.getTime() + BENIN_OFFSET_MS;
  let added = 0;
  while (added < count) {
    shifted += DAY_MS;
    if (!isWeekend(shifted)) added += 1;
  }
  return new Date(shifted - BENIN_OFFSET_MS);
}

module.exports = { addBusinessDays };
