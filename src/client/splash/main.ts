import { requestExpandedMode } from '@devvit/web/client';

// Must run synchronously inside the click: Reddit only expands the post for a trusted user gesture.
document.getElementById('start')?.addEventListener('click', (event) => {
  requestExpandedMode(event, 'game');
});
