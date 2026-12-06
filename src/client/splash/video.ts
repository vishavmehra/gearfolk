// The machine loop on the splash: a short muted video of today's machine, played so that it shows today's symptom.
// `loops/<machine>.{webm,mp4,jpg}` come from the assets lane; every file is optional (the painted sign shows when they are missing).

import type { MachineId, RepairSymptom } from '../../shared/game/content';

/** How long a stopped machine stays still before the loop starts again (a spring fault runs briefly, then stops). */
const HOLD_MS = 1400;

/** How to play the loop for a symptom: the speed, and when to stop (`null` = keep looping). */
export function symptomPlayback(symptom: RepairSymptom): { rate: number; stopAfterMs: number | null } {
  if (symptom.kind === 'short_runtime') return { rate: 1, stopAfterMs: Math.max(0, symptom.seconds) * 1000 };
  // Browsers play 0.0625x to 16x; a machine that runs that far off would not be a fair puzzle anyway.
  return { rate: Math.min(4, Math.max(0.25, symptom.ratio)), stopAfterMs: null };
}

/** The files for a machine, relative to the page (the build base is `./`). */
export function loopUrls(machine: MachineId): { webm: string; mp4: string; poster: string } {
  return { webm: `./loops/${machine}.webm`, mp4: `./loops/${machine}.mp4`, poster: `./loops/${machine}.jpg` };
}

export interface LoopHandle {
  /** Stops timers and listeners. */
  dispose(): void;
}

/**
 * Loads and plays the loop. Plays only while the page is visible and on screen, and not at all under `prefers-reduced-motion`
 * (the poster stays). Calls `onMedia('poster' | 'video')` when something real can be shown, so the sign underneath can hide.
 */
export function mountLoop(
  stage: HTMLElement,
  video: HTMLVideoElement,
  machine: MachineId,
  symptom: RepairSymptom,
  onMedia: (what: 'poster' | 'video') => void
): LoopHandle {
  const urls = loopUrls(machine);
  const { rate, stopAfterMs } = symptomPlayback(symptom);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  let onScreen = true;
  let timer: number | undefined;

  const wantPlay = (): boolean => !reduce.matches && !document.hidden && onScreen;
  const clear = (): void => window.clearTimeout(timer);

  const play = (): void => {
    clear();
    if (!wantPlay()) return video.pause();
    // A machine that stops (the spring) always starts over, so each view shows the same short run.
    if (stopAfterMs !== null && video.paused) video.currentTime = 0;
    // A rejected play() (autoplay policy) just leaves the poster up; there is nothing to do about it.
    void video.play().catch(() => undefined);
  };

  video.muted = true;
  video.loop = stopAfterMs === null;
  video.defaultPlaybackRate = rate;
  video.playbackRate = rate;
  for (const [type, src] of [['video/webm', urls.webm], ['video/mp4', urls.mp4]] as const) {
    const source = document.createElement('source');
    source.type = type;
    source.src = src;
    video.append(source);
  }
  // An error on the last source means no file played: hide the video so the sign shows.
  video.lastElementChild?.addEventListener('error', () => stage.classList.add('no-video'));
  video.addEventListener('loadeddata', () => onMedia('video'), { once: true });
  video.addEventListener('playing', () => {
    if (stopAfterMs === null) return;
    clear();
    timer = window.setTimeout(() => {
      video.pause();
      timer = window.setTimeout(() => {
        video.currentTime = 0;
        play();
      }, HOLD_MS);
    }, stopAfterMs / rate);
  });

  const poster = new Image();
  poster.addEventListener('load', () => onMedia('poster'), { once: true });
  poster.src = urls.poster;
  video.poster = urls.poster;

  const io = new IntersectionObserver((entries) => {
    onScreen = entries.some((e) => e.isIntersecting);
    play();
  });
  io.observe(stage);
  const onVisibility = (): void => play();
  document.addEventListener('visibilitychange', onVisibility);
  reduce.addEventListener('change', onVisibility);
  video.load();
  play();

  return {
    dispose() {
      clear();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      reduce.removeEventListener('change', onVisibility);
      video.pause();
    },
  };
}
