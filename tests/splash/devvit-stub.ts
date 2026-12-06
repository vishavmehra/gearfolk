// Stand-in for `@devvit/web/client` on the fixture pages: the page's mode comes from `?mode=inline|expanded`, realtime does nothing.
export const context = { postData: { day: '2026-12-12' } };
export const getWebViewMode = (): 'inline' | 'expanded' => (new URLSearchParams(location.search).get('mode') === 'expanded' ? 'expanded' : 'inline');
export const requestExpandedMode = (): void => undefined;
export const connectRealtime = (): void => undefined;
export const disconnectRealtime = (): void => undefined;
