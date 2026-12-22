let globalScannerPlayGuardInstalled = false;

function isPlayInterruptedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as {name?: string}).name;
  const message = (err as {message?: string}).message ?? '';
  return (
    name === 'AbortError' ||
    /interrupted by (a call to pause|a new load request)/i.test(message)
  );
}

function ensureScannerPlayGuard(): void {
  if (globalScannerPlayGuardInstalled || typeof HTMLVideoElement === 'undefined') return;
  globalScannerPlayGuardInstalled = true;
  const nativePlay = HTMLVideoElement.prototype.play;
  HTMLVideoElement.prototype.play = function (this: HTMLVideoElement): Promise<void> {
    const insideScanner = Boolean(
      this.closest?.('#qr-reader-region, #pc-caisse-qr-region')
    );
    if (!insideScanner) {
      return nativePlay.call(this);
    }
    try {
      const result = nativePlay.call(this);
      if (result && typeof result.catch === 'function') {
        return result.catch((err: unknown) => {
          if (isPlayInterruptedError(err)) {
            return undefined;
          }
          throw err;
        });
      }
      return result;
    } catch (err) {
      if (isPlayInterruptedError(err)) {
        return Promise.resolve();
      }
      throw err;
    }
  };
}

/**
 * Neutralizes html5-qrcode's aggressive video `onabort`/`onerror` handlers
 * (which throw uncaught string exceptions when a stream is stopped or aborted)
 * and catches harmless AbortError rejections from its unhandled `video.play()`.
 */
export function neutralizeVideoHandlers(containerId: string): void {
  ensureScannerPlayGuard();
  const container = document.getElementById(containerId);
  if (!container) return;
  const videos = container.querySelectorAll('video');
  videos.forEach((videoEl) => {
    videoEl.onabort = null;
    videoEl.onerror = null;
  });
}

export function observeAndNeutralizeVideoHandlers(containerId: string): () => void {
  const container = document.getElementById(containerId);
  if (!container) return () => {};

  neutralizeVideoHandlers(containerId);

  const observer = new MutationObserver(() => {
    neutralizeVideoHandlers(containerId);
  });
  observer.observe(container, {childList: true, subtree: true});

  return () => {
    observer.disconnect();
  };
}

export async function waitForVideoSurfaceSettled(
  containerId: string,
  maxWaitMs = 350
): Promise<void> {
  const container = document.getElementById(containerId);
  const videoEl = container?.querySelector('video');
  if (!videoEl) return;

  videoEl.onabort = null;
  videoEl.onerror = null;

  // If the video element hasn't loaded metadata/frames yet, let any pending play() settle briefly
  if (videoEl.readyState >= 2 || videoEl.paused) {
    return;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      videoEl.removeEventListener('playing', finish);
      videoEl.removeEventListener('canplay', finish);
      videoEl.removeEventListener('error', finish);
      resolve();
    };
    const timer = window.setTimeout(finish, maxWaitMs);
    videoEl.addEventListener('playing', finish, {once: true});
    videoEl.addEventListener('canplay', finish, {once: true});
    videoEl.addEventListener('error', finish, {once: true});
  });
}

export function safeDetachVideoSurface(containerId: string): void {
  const container = document.getElementById(containerId);
  if (!container) return;
  const videos = container.querySelectorAll('video');
  videos.forEach((videoEl) => {
    videoEl.onabort = null;
    videoEl.onerror = null;
    try {
      const stream = videoEl.srcObject;
      if (stream && typeof (stream as MediaStream).getTracks === 'function') {
        (stream as MediaStream).getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // Ignore track stop errors
          }
        });
      }
      if (videoEl.srcObject !== null) {
        videoEl.srcObject = null;
      }
    } catch {
      // Ignore video surface detach errors
    }
  });
}
