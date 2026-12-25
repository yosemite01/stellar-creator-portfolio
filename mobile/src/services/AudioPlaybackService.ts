/**
 * Shared background-capable audio player (expo-audio).
 *
 * One module-level player backs the Audio screen and the persistent
 * MiniPlayer; playback state is mirrored into `useUIStore` so both stay in sync.
 */
import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
  type AudioSource,
  type AudioStatus,
} from 'expo-audio';
import { useUIStore } from '../store';

/** Playback snapshot exposed to screens (milliseconds, like the old expo-av API). */
export interface PlaybackStatus {
  isLoaded: boolean;
  isPlaying: boolean;
  isBuffering: boolean;
  positionMillis: number;
  durationMillis: number;
}

type TrackMetadata = { title: string; creator: string; artworkUrl?: string };

let player: AudioPlayer | null = null;
let statusListener: ((status: PlaybackStatus) => void) | null = null;
let subscription: { remove: () => void } | null = null;
let hasInitialized = false;

function toStatus(s: AudioStatus): PlaybackStatus {
  return {
    isLoaded: s.isLoaded,
    isPlaying: s.playing,
    isBuffering: s.isBuffering,
    positionMillis: Math.round((s.currentTime ?? 0) * 1000),
    durationMillis: Math.round((s.duration ?? 0) * 1000),
  };
}

function snapshot(): PlaybackStatus | null {
  return player ? toStatus(player.currentStatus) : null;
}

function attachListener(): void {
  if (!player) return;
  subscription?.remove();
  subscription = player.addListener('playbackStatusUpdate', (s) => {
    const status = toStatus(s);
    if (!status.isBuffering) {
      useUIStore.setState({ isAudioPlaying: status.isPlaying });
    }
    statusListener?.(status);
  });
}

async function ensureAudioMode(): Promise<void> {
  if (!hasInitialized) {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'duckOthers',
      allowsRecording: false,
    });
    hasInitialized = true;
  }
}

/** Configures the shared audio mode (once) and lazily creates the module-level player. */
export async function initializeAudioPlayerAsync(): Promise<void> {
  await ensureAudioMode();
  if (!player) {
    player = createAudioPlayer(null);
    attachListener();
  }
}

/** Replaces the current audio with `source`, paused. */
export async function loadAudioAsync(source: AudioSource): Promise<PlaybackStatus | null> {
  await initializeAudioPlayerAsync();
  if (!player) return null;
  player.pause();
  player.replace(source);
  return snapshot();
}

/** Resumes playback and updates the shared `isAudioPlaying` UI state. */
export async function playAudioAsync(): Promise<PlaybackStatus | null> {
  if (!player) return null;
  player.play();
  useUIStore.setState({ isAudioPlaying: true });
  return snapshot();
}

/** Pauses playback and updates the shared `isAudioPlaying` UI state. */
export async function pauseAudioAsync(): Promise<PlaybackStatus | null> {
  if (!player) return null;
  player.pause();
  useUIStore.setState({ isAudioPlaying: false });
  return snapshot();
}

/** Stops playback (pause + rewind) and updates the shared UI state. */
export async function stopAudioAsync(): Promise<PlaybackStatus | null> {
  if (!player) return null;
  player.pause();
  await player.seekTo(0);
  useUIStore.setState({ isAudioPlaying: false });
  return snapshot();
}

/** Seeks to `positionMillis`. */
export async function seekAudioAsync(positionMillis: number): Promise<PlaybackStatus | null> {
  if (!player) return null;
  await player.seekTo(positionMillis / 1000);
  return snapshot();
}

/** Registers `listener` for playback status updates. */
export function setAudioPlaybackStatusListener(listener: (status: PlaybackStatus) => void): void {
  statusListener = listener;
}

/** Releases the player and clears the shared `currentTrack` UI state. */
export async function unloadAudioAsync(): Promise<void> {
  subscription?.remove();
  subscription = null;
  if (player) {
    player.remove();
    player = null;
  }
  useUIStore.setState({ currentTrack: null, isAudioPlaying: false });
}

/**
 * Loads `uri` and starts playback immediately, storing `metadata` as the
 * shared `currentTrack` (for the mini-player) and enabling lock-screen controls.
 */
export async function loadAndPlayAsync(
  uri: string,
  metadata: TrackMetadata,
): Promise<PlaybackStatus | null> {
  await initializeAudioPlayerAsync();
  if (!player) return null;

  useUIStore.setState({ currentTrack: metadata });
  player.replace({ uri });
  player.setActiveForLockScreen(true, {
    title: metadata.title,
    artist: metadata.creator,
    artworkUrl: metadata.artworkUrl,
  });
  player.play();
  useUIStore.setState({ isAudioPlaying: true });
  return snapshot();
}
