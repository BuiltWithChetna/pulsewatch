import { DEMO_TARGET_PORT, startDemoTarget } from './demoTarget.js';

await startDemoTarget({
  onAlert: (alert) => console.log(`Alert received: ${alert.title}. ${alert.text}`),
});
console.log(`Demo websites running on http://127.0.0.1:${DEMO_TARGET_PORT}`);
console.log('/shop works, /search is slow, /payments fails 3 minutes in every 10, /reports is down');
