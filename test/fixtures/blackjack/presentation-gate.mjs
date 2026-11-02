// In-memory sink fixture for coordinator delivery/replay tests.
// Production ordering is enforced by presentation/postgres-receiver.mjs in PostgreSQL.
export function createPresentationGate() {
  const last = new Map();
  return {
    accept(row) {
      const prev = last.get(row.roomId) ?? 0;
      if (row.ver === prev) return 'duplicate';
      if (!(row.ver > prev)) return 'stale';
      last.set(row.roomId, row.ver);
      return 'new';
    },
    lastAccepted: roomId => last.get(roomId) ?? 0,
  };
}
