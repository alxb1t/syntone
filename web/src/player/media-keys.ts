import type { Player, PlayerState } from './player';

/** In seconds. Chrome takes a shorter sound for one that no media key is for. */
const SILENCE = 10;
const RATE = 8000;

/**
 * The media keys, the buttons of headphones and Control Centre act on this page, from its first Play on, and show what
 * it plays. The computer gives them to whoever began to play last, the Mac app or this page.
 *
 * A browser asks for them only when a media element plays, and does not count sound that is made by Web Audio, as all of
 * the player's is. So a silent one plays along.
 *
 * What it gives back takes the page out of it.
 */
export function joinMediaKeys(player: Player): () => void {
  // Not every browser has it, though the types say so.
  const session = navigator.mediaSession as MediaSession | undefined;
  if (!session) return () => undefined;

  const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', player.play],
    ['pause', player.pause],
    ['nexttrack', player.next],
    ['previoustrack', player.previous],
    [
      'seekto',
      ({ seekTime }) => {
        if (seekTime !== undefined) player.seek(seekTime);
      },
    ],
  ];
  for (const [action, act] of actions) session.setActionHandler(action, act);

  let silence: HTMLAudioElement | undefined;
  let told: Told | undefined;
  const tell = () => {
    const state = player.getState();
    if (state.playing && !silence) silence = silentSound();
    if (!silence) return; // nothing has played yet: the keys are another's
    const now: Told = { ...seen(state), place: player.getPlace(), at: performance.now() };
    if (told && isSame(told, now)) return;
    if (now.track !== told?.track || now.name !== told?.name || now.kind !== told.kind) {
      session.metadata = state.track
        ? new MediaMetadata({ title: now.name, artist: now.kind })
        : null;
    }
    if (now.playing !== told?.playing) {
      session.playbackState = now.playing ? 'playing' : 'paused';
      // It may be refused when Pause comes at once after Play.
      if (now.playing) void silence.play().catch(() => undefined);
      else silence.pause();
    }
    session.setPositionState(
      state.track && {
        duration: now.length,
        position: Math.min(now.place, now.length),
        playbackRate: 1,
      },
    );
    told = now;
  };
  tell();
  const leaves = [player.subscribe(tell), player.subscribeToTime(tell)];
  return () => {
    for (const leave of leaves) leave();
    silence?.pause();
    session.metadata = null;
    session.playbackState = 'none';
    for (const [action] of actions) session.setActionHandler(action, null);
  };
}

/** What was told last, and when, in milliseconds. */
interface Told {
  track: string | undefined;
  name: string;
  kind: string;
  /** In seconds, as the place. */
  length: number;
  playing: boolean;
  place: number;
  at: number;
}

const seen = ({ track, playing }: PlayerState) => ({
  track: track?.id,
  name: track?.name ?? '',
  kind: track ? `${track.category} · ${track.mood}` : '',
  length: track?.length ?? 0,
  playing,
});

/** The place moves on there by itself. It is told anew only when the track is not where it was to be by now. */
function isSame(told: Told, now: Told): boolean {
  const since = told.playing ? (now.at - told.at) / 1000 : 0;
  return (
    told.track === now.track &&
    told.name === now.name &&
    told.kind === now.kind &&
    told.playing === now.playing &&
    Math.abs(now.place - told.place - since) <= 2
  );
}

/** It goes on for as long as it is not paused. Not `muted`, nor at volume 0: that would not count either. */
function silentSound(): HTMLAudioElement {
  const samples = SILENCE * RATE;
  const file = new DataView(new ArrayBuffer(44 + samples));
  const text = (at: number, letters: string) => {
    for (let i = 0; i < letters.length; i++) file.setUint8(at + i, letters.charCodeAt(i));
  };
  // A WAV file: 8 bits, mono. In 8 bits 128 is the middle.
  text(0, 'RIFF');
  file.setUint32(4, 36 + samples, true);
  text(8, 'WAVEfmt ');
  file.setUint32(16, 16, true);
  file.setUint16(20, 1, true);
  file.setUint16(22, 1, true);
  file.setUint32(24, RATE, true);
  file.setUint32(28, RATE, true);
  file.setUint16(32, 1, true);
  file.setUint16(34, 8, true);
  text(36, 'data');
  file.setUint32(40, samples, true);
  new Uint8Array(file.buffer, 44).fill(128);
  const sound = new Audio(URL.createObjectURL(new Blob([file], { type: 'audio/wav' })));
  sound.loop = true;
  return sound;
}
