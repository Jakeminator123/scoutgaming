// One rule set for a new player account: the sign-in page (blackjack-entry.mjs) checks it
// before sending, and POST /api/auth/player/register (storage/async-player-auth.mjs)
// enforces it. The server lowercases the username, so the page does the same.
export const PLAYER_USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const PLAYER_PASSWORD_LENGTH = Object.freeze({ min: 12, max: 128 });
export const normalizePlayerUsername = value => String(value ?? '').trim().toLowerCase();

// null when the details can create an account, otherwise the field that cannot.
export function playerAccountProblem(username, password) {
  if (typeof username !== 'string' || !PLAYER_USERNAME.test(username)) return 'username';
  if (typeof password !== 'string' || password.length < PLAYER_PASSWORD_LENGTH.min
    || password.length > PLAYER_PASSWORD_LENGTH.max) return 'password';
  return null;
}
