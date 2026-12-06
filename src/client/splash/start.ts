// The Start tap. Reddit expands the post only for a trusted user gesture, so the request must happen inside the click handler:
// this function is deliberately synchronous (no `async`, no `await` before the call), and the test pins that.

import { requestExpandedMode } from '@devvit/web/client';

/** The `post.entrypoints` key of the expanded race bench (devvit.json). */
export const GAME_ENTRY = 'game';

/** Opens today's repair full screen. `expand` is injectable for tests. */
export function handleStart(event: MouseEvent, expand: typeof requestExpandedMode = requestExpandedMode): void {
  expand(event, GAME_ENTRY);
}
