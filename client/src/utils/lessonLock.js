// Reads the server's 403 lesson_locked answer (server/lessonAccess.js, bug M3).
// Shown by components/learning/LessonLocked.jsx.

/** The lock in a 403 body, or null when the body is anything else. */
export function lessonLockFrom(status, body) {
  return status === 403 && body?.code === "lesson_locked" ? body : null;
}

/** lessonLockFrom for a fetch Response; leaves the response unread. */
export async function readLessonLock(response) {
  if (!response || response.status !== 403) return null;
  const body = await response.clone().json().catch(() => null);
  return lessonLockFrom(response.status, body);
}
