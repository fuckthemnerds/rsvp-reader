/**
 * Touch and mobile gesture controller for RSVP reader.
 *
 * Implements the locked Android / mobile input map:
 * - Tap center: toggle play/pause
 * - Swipe up/down: WPM ±10
 * - Swipe left/right: scrub prev/next chunk
 * - Double tap left/right edges: scrub backward/forward
 * - Triple tap left edge: restart paragraph
 * - Wheel on viewport: WPM ±10
 */

export interface TouchControllerOptions {
  readonly onTogglePlay: () => void;
  readonly onStepWpm: (delta: number) => void;
  readonly onNextChunk: () => void;
  readonly onPrevChunk: () => void;
  readonly onRestartParagraph: () => void;
}

export interface TouchControllerHandle {
  destroy(): void;
}

export function attachTouchControls(
  element: HTMLElement,
  options: TouchControllerOptions,
): TouchControllerHandle {
  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartTime = 0;
  let tapCountLeft = 0;
  let lastTapTime = 0;
  let tapTimer: ReturnType<typeof setTimeout> | null = null;

  const MIN_SWIPE_DISTANCE = 40;
  const MAX_SWIPE_TIME = 400;

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    if (!touch) return;
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    touchStartTime = Date.now();
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (e.changedTouches.length !== 1) return;
    const touch = e.changedTouches[0];
    if (!touch) return;

    const deltaX = touch.clientX - touchStartX;
    const deltaY = touch.clientY - touchStartY;
    const deltaTime = Date.now() - touchStartTime;
    const absX = Math.abs(deltaX);
    const absY = Math.abs(deltaY);

    // Check for swipe
    if (deltaTime <= MAX_SWIPE_TIME && (absX >= MIN_SWIPE_DISTANCE || absY >= MIN_SWIPE_DISTANCE)) {
      if (absY > absX) {
        // Vertical swipe: Up = +10 WPM, Down = -10 WPM
        if (deltaY < 0) {
          options.onStepWpm(1);
        } else {
          options.onStepWpm(-1);
        }
      } else {
        // Horizontal swipe: Left = next, Right = prev
        if (deltaX < 0) {
          options.onNextChunk();
        } else {
          options.onPrevChunk();
        }
      }
      return;
    }

    // Tap handling (small motion)
    if (absX < 15 && absY < 15 && deltaTime < 300) {
      const rect = element.getBoundingClientRect();
      const relativeX = (touch.clientX - rect.left) / rect.width;
      const now = Date.now();

      if (relativeX < 0.25) {
        // Left edge tap
        if (now - lastTapTime < 350) {
          tapCountLeft += 1;
        } else {
          tapCountLeft = 1;
        }
        lastTapTime = now;

        if (tapTimer) clearTimeout(tapTimer);
        tapTimer = setTimeout(() => {
          if (tapCountLeft === 3) {
            options.onRestartParagraph();
          } else if (tapCountLeft === 2) {
            options.onPrevChunk();
          } else if (tapCountLeft === 1) {
            options.onTogglePlay();
          }
          tapCountLeft = 0;
        }, 360);
      } else if (relativeX > 0.75) {
        // Right edge tap (double tap = next chunk)
        if (now - lastTapTime < 350) {
          if (tapTimer) clearTimeout(tapTimer);
          options.onNextChunk();
          lastTapTime = 0;
        } else {
          lastTapTime = now;
          tapTimer = setTimeout(() => {
            options.onTogglePlay();
            lastTapTime = 0;
          }, 360);
        }
      } else {
        // Center tap: toggle play
        options.onTogglePlay();
      }
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (e.deltaY < 0) {
      options.onStepWpm(1);
    } else if (e.deltaY > 0) {
      options.onStepWpm(-1);
    }
  };

  element.addEventListener('touchstart', onTouchStart, { passive: true });
  element.addEventListener('touchend', onTouchEnd, { passive: true });
  element.addEventListener('wheel', onWheel, { passive: false });

  return {
    destroy: () => {
      element.removeEventListener('touchstart', onTouchStart);
      element.removeEventListener('touchend', onTouchEnd);
      element.removeEventListener('wheel', onWheel);
      if (tapTimer) clearTimeout(tapTimer);
    },
  };
}
