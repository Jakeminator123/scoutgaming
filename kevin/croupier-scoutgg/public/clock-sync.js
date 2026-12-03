// The table's clock: how far the server's clock is from this device's (ms), from the answers to the state question.
// Emil 12 Nov ("it must flow on a worse line too"): the offset was taken from the LATEST answer alone, as the middle of
// its round trip. On an uneven line (a phone on the move, a busy wifi) one answer takes 60 ms and the next 400, mostly
// in one direction, so the middle is off by up to half the round trip: the clock jumped back and forth by 100-200 ms,
// and every clip of the plan started that much early or late (then ran faster to catch up, or was cut). Now the answer
// with the SHORTEST round trip of the last 20 s decides (it has the least room to be wrong, at most half of its own
// round trip), as NTP picks its sample. A device whose clock is set, or a tab that slept, is followed within 20 s, and
// at once when the best sample would be off by more than its own and the new one's uncertainty together.
export function createClockSync({ windowMs = 20000 } = {}) {
  let samples = [], offset = 0;
  return {
    /** An answer with the server's time, asked at sentAt and received at receivedAt (this device's clock). The offset to use. */
    add(serverNow, sentAt, receivedAt = Date.now()) {
      if (!Number.isFinite(serverNow) || !Number.isFinite(sentAt)) return offset;
      const rtt = Math.max(0, receivedAt - sentAt), sample = { rtt, offset: serverNow - (sentAt + receivedAt) / 2, at: receivedAt };
      // this device's clock moved (set by hand, a sleep): the samples before it describe another clock
      samples = samples.filter(s => receivedAt - s.at <= windowMs && s.at <= receivedAt && Math.abs(s.offset - sample.offset) <= (s.rtt + rtt) / 2 + 5);
      samples.push(sample);
      offset = samples.reduce((best, s) => (s.rtt < best.rtt ? s : best)).offset;
      return offset;
    },
    reset() { samples = []; },
    get offset() { return offset; },
  };
}
