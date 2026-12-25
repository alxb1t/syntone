import type { PulseStrength } from '../parts';
import {
  fetchAudio,
  fetchBeats,
  fetchLibrary,
  type Library,
  savePulse,
  type Track,
} from './library';
import { DEPTHS } from './pulse';
import { matches } from './selection';
import { addModulator, Voice } from './voice';

/** What the pages show. */
export interface PlayerState {
  /** Undefined until the server has answered. */
  library: Library | undefined;
  /** The one that plays, or would with a press of Play. Undefined when nothing matches the selection. */
  track: Track | undefined;
  /** What was asked for last. The sound comes once the track is fetched and decoded. */
  playing: boolean;
  pulse: PulseStrength;
}

/**
 * From the press to the sound, in seconds. By then the audio thread has the voice: a track that started late would be
 * beside its pulse.
 */
const LEAD = 0.1;

/** Plays the library. There is one for the whole app, above its places. */
export class Player {
  private state: PlayerState = {
    library: undefined,
    track: undefined,
    playing: false,
    pulse: 'Medium',
  };
  private readonly listeners = new Set<() => void>();
  private output: ReturnType<typeof open> | undefined;
  /** From when a track is being fetched until it ends. */
  private busy = false;
  private voice: Voice | undefined;

  readonly getState = () => this.state;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly load = async () => {
    const library = await fetchLibrary();
    const track = library.tracks.find((track) => matches(track, library.selection));
    this.change({ library, track, pulse: library.pulse });
  };

  readonly play = () => {
    const { track } = this.state;
    if (!track) return;
    this.change({ playing: true });
    // Not before a press: browsers block the sound of a page until then.
    this.output ??= open();
    void this.output.context.resume();
    if (!this.busy) void this.start(track, this.output);
  };

  /** The time of the audio context stands still, and with it the track and its pulse. */
  readonly pause = () => {
    this.change({ playing: false });
    void this.output?.context.suspend();
  };

  readonly setPulse = (pulse: PulseStrength) => {
    this.change({ pulse });
    this.voice?.setDepth(DEPTHS[pulse]);
    void savePulse(pulse);
  };

  private async start(track: Track, { context, ready }: ReturnType<typeof open>) {
    const over = () => {
      this.busy = false;
      this.voice = undefined;
      this.pause();
    };
    this.busy = true;
    try {
      const [audio, beats] = await Promise.all([
        fetchAudio(track.id).then((file) => context.decodeAudioData(file)),
        fetchBeats(track.id),
        ready,
      ]);
      const depth = DEPTHS[this.state.pulse];
      this.voice = new Voice(
        context,
        audio,
        { beats, depth, at: context.currentTime + LEAD },
        over,
      );
    } catch (error) {
      console.error(`${track.name} cannot be played`, error);
      over();
    }
  }

  private change(changes: Partial<PlayerState>) {
    this.state = { ...this.state, ...changes };
    for (const listener of this.listeners) listener();
  }
}

function open() {
  const context = new AudioContext({ latencyHint: 'playback' });
  return { context, ready: addModulator(context) };
}
