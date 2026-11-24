import { requestJson } from '../config/api-client.js';
import { API_BASE } from '../config/api.js';

// Errors carry an `i18n:` key, not text: the page translates it at render, so
// the message follows a language switch (see authMessage in auth/session.js).
export async function loadLeaderboard(boardKey, { apiBase = API_BASE, fetchImpl = fetch } = {}) {
  let data;
  try {
    data = await requestJson(`/api/leaderboard?board=${encodeURIComponent(boardKey)}&limit=20`, {
      base: apiBase, fetchImpl
    });
  } catch (error) {
    if (error.kind === 'network') throw new Error('i18n:leaderboard.errors.network');
    if (error.kind === 'unauthorized') throw new Error('i18n:leaderboard.errors.unauthorized');
    if (error.kind === 'invalid') throw new Error('i18n:leaderboard.errors.invalid');
    throw new Error('i18n:leaderboard.loadFailed');
  }
  if (!Array.isArray(data?.rows)) throw new Error('i18n:leaderboard.errors.invalid');
  return data;
}
