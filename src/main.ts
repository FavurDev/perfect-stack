import { app } from 'electron';
import pino from 'pino';

/** Exact window title required by SOW-REQ-001. Task 5 owns the real BrowserWindow. */
export const WINDOW_TITLE = 'Favur - Perfect Stack';

const logger = pino({ name: 'perfect-stack-main' });

app.on('window-all-closed', () => {
  app.quit();
});

void app.whenReady().then(() => {
  logger.info({ event: 'main-ready', title: WINDOW_TITLE }, 'Electron main process ready');
});
