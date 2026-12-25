/**
 * @fileoverview Renderer composition root for the GUI spike.
 *
 * Wires the project-owned loglevel logger, the 720x960 Canvas 2D spike
 * renderer, the physical DOM input adapter, and the narrow `window.spikeBridge`
 * preload API. Any initialization failure is logged and rendered as plain
 * recoverable text (no raw stack trace) so the window never appears blank.
 */

import log from 'loglevel';

import { createSpikeInput } from './input/input.js';
import type { Logger } from './logging.js';
import { createSpikeCanvasRenderer } from './render/canvas.js';

const loglevelLogger = log.getLogger('perfect-stack-renderer');
loglevelLogger.setLevel('info');

const logger: Logger = {
  debug: (context, message) => {
    loglevelLogger.debug(context, message ?? '');
  },
  info: (context, message) => {
    loglevelLogger.info(context, message ?? '');
  },
  warn: (context, message) => {
    loglevelLogger.warn(context, message ?? '');
  },
  error: (context, message) => {
    loglevelLogger.error(context, message ?? '');
  },
};

/** Render plain recoverable error text into the document body. */
function renderRecoverableError(): void {
  const message = document.createElement('p');
  message.textContent =
    'Perfect Stack GUI spike could not initialize its renderer. Restart the application.';
  message.style.color = '#E2E8F0';
  message.style.font = '14px Consolas, monospace';
  message.style.padding = '24px';
  document.body.replaceChildren(message);
}

const canvas = document.getElementById('spike-canvas');
if (!(canvas instanceof HTMLCanvasElement)) {
  logger.error({ event: 'spike-canvas-missing' });
  renderRecoverableError();
} else {
  try {
    const renderer = createSpikeCanvasRenderer(canvas, logger);
    const input = createSpikeInput({
      windowTarget: window,
      canvasTarget: canvas,
      logger,
      onInput: (event) => {
        renderer.recordInput(event);
        window.spikeBridge?.reportSpikeInput(event.kind, event.count);
      },
      onQuit: () => {
        window.spikeBridge?.requestQuit();
      },
    });

    window.addEventListener('beforeunload', () => {
      input.dispose();
      renderer.dispose();
    });
  } catch (error) {
    logger.error({ event: 'spike-renderer-init-failed', error: String(error) });
    renderRecoverableError();
  }
}
