import type { PulseStrength } from '../parts';
import {
  fetchAudio,
  fetchBeats,
  fetchLibrary,
  type Library,
  savePulse,
  type Track,
} from './library';
import { gainFor } from './loudness';
import { Order, type Turn } from './order';
import { Output } from './output';
import { DEPTHS } from './pulse';
import { matches } from './selection';
import { Shelf } from './shelf';
import { type Loaded, Voice, type VoiceOptions } from './voice';

/** What the pages show. */
export interface PlayerState {
  /** Undefined until the server has answered. */
  library: Library | undefined;
  /** The one that plays, or would with a press of Play. Undefined when nothing matches the selection. */
  track: Track | undefined;
  /** Whether a track played before this one. */
  hasPrevious: boolean;
  /** What was asked for last. The sound comes once the track is fetched and decoded. */
  playing: boolean;
  pulse: PulseStrength;
}

/**
 * From the press to the sound, in seconds. By then the audio thread has the voice: a track that started late would be
 * beside its pulse.
 */
const LEAD = 0.1;
/** The fade from one track to another after a press, in seconds. */
const FADE = 1;
/** The fade in of a track that starts out of silence: only so that it does not click. */
const SOFT = 0.02;

/** Plays the library without an end. There is one for the whole app, above its places. */
export class Player {
  private state: PlayerState = {
    library: undefined,
    track: undefined,
    hasPrevious: false,
    playing: false,
    pulse: 'Medium',
  };
  private readonly listeners = new Set<() => void>();
  private readonly order = new Order();
  private output: Output | undefined;
  /** Only the current track and the next one stay there: a decoded one is large. */
  private readonly shelf = new Shelf((id, signal) => this.fetch(id, signal));
  /** All that sound, those that fade out too, and the next one. */
  private readonly voices = new Set<Voice>();
  /** The one that sounds as the current track. While that is on its way here, it is the one before. */
  private voice: Voice | undefined;
  /** The next one, which starts by the audio clock when the current one ends. */
  private waiting: Voice | undefined;
  /** Counts the calls of `arrange`, so that one still waiting for a track knows that there was another since. */
  private arrangement = 0;

  readonly getState = () => this.state;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly load = async () => {
    const library = await fetchLibrary();
    this.order.tracks = library.tracks
      .filter((track) => matches(track, library.selection))
      .map(({ id }) => id);
    if (!this.order.current) this.order.forward();
    this.change({ library, pulse: library.pulse });
    this.show();
  };

  readonly play = () => {
    if (!this.state.track) return;
    this.change({ playing: true });
    // Not before a press: browsers block the sound of a page until then.
    this.output ??= new Output();
    this.output.play();
    void this.arrange();
  };

  readonly pause = () => {
    this.change({ playing: false });
    this.output?.pause();
  };

  readonly next = () => {
    this.go(() => this.order.forward());
  };

  readonly previous = () => {
    this.go(() => this.order.back());
  };

  readonly setPulse = (pulse: PulseStrength) => {
    this.change({ pulse });
    for (const voice of this.voices) voice.setDepth(DEPTHS[pulse]);
    void savePulse(pulse);
  };

  /** To another track, because of a press. */
  private go(move: () => boolean) {
    // The next track may sound already, with the browser about to say so.
    const { context } = this.output ?? {};
    if (context && this.waiting?.startsBy(context.currentTime)) this.turnOver();
    if (!move()) return;
    if (context && !this.state.playing) {
      // Play is to start with the new track, not with the rest of the old one. That may still be heard for a moment
      // when Pause was only just pressed.
      this.voice = this.waiting = undefined;
      const heard = context.state === 'running';
      for (const voice of this.voices) {
        if (heard) voice.leave(context.currentTime, SOFT);
        else voice.drop();
      }
    }
    void this.arrange();
  }

  /**
   * Makes the sound follow the order: the current track sounds, and the next one waits for its end. It is called
   * after every change of either, and picks up from whatever is there.
   */
  private async arrange() {
    const arrangement = ++this.arrangement;
    const outdated = () => arrangement !== this.arrangement;
    const cannot = new Set<string>();
    /** Undefined when it cannot be played. */
    const load = async ({ id }: Turn) => {
      this.shelf.keep([id, this.order.current?.id ?? id]);
      try {
        return await this.shelf.get(id);
      } catch (error) {
        if (!outdated()) console.error(`${this.track(id)?.name ?? id} cannot be played`, error);
        cannot.add(id);
        return undefined;
      }
    };

    this.show();
    if (this.waiting && this.waiting.turn !== this.order.next()) {
      const { waiting } = this;
      this.waiting = undefined;
      waiting.drop();
    }
    const { output } = this;
    if (!output) return;

    while (!this.voice || this.voice.turn !== this.order.current) {
      const turn = this.order.current;
      if (!turn) {
        // None can be played. The next press of Play tries them again.
        this.order.forward();
        this.show();
        this.pause();
        return;
      }
      const loaded = await load(turn);
      if (outdated()) return;
      if (!loaded) {
        this.order.passOver(cannot);
        this.show();
      } else if (!this.state.playing) {
        return; // Play comes here again.
      } else {
        const at = output.context.currentTime + LEAD;
        const fadeIn = this.voices.size > 0 ? FADE : SOFT;
        this.voice = undefined;
        for (const voice of this.voices) voice.leave(at, FADE);
        this.voice = this.sound(output, turn, loaded, { at, fadeIn });
      }
    }

    while (!this.waiting) {
      const turn = this.order.next(cannot);
      if (!turn) return; // The current one is the last. `ended` sees to it.
      const loaded = await load(turn);
      if (outdated()) return;
      if (!loaded) continue;
      if (!this.state.playing) return;
      // It starts with the fade at the end of the current one, or if it comes too late for that, at once.
      const { endsFrom, fadeOut } = this.voice;
      const soonest = output.context.currentTime + LEAD;
      const when =
        endsFrom > soonest ? { at: endsFrom, fadeIn: fadeOut } : { at: soonest, fadeIn: FADE };
      const waiting = this.sound(output, turn, loaded, when);
      this.waiting = waiting;
      output.at(when.at, () => {
        if (this.waiting === waiting) this.turnOver();
      });
    }
  }

  /** The next track has started: it is the current one now. */
  private turnOver() {
    this.voice = this.waiting;
    this.waiting = undefined;
    this.order.forward();
    void this.arrange();
  }

  private sound(
    { input }: Output,
    turn: Turn,
    loaded: Loaded,
    when: Pick<VoiceOptions, 'at' | 'fadeIn'>,
  ): Voice {
    const gain = gainFor(this.track(turn.id)?.loudness ?? null);
    const depth = DEPTHS[this.state.pulse];
    const voice = new Voice(turn, loaded, { gain, depth, ...when }, input, this.ended);
    this.voices.add(voice);
    return voice;
  }

  private readonly ended = (voice: Voice) => {
    this.voices.delete(voice);
    if (voice !== this.voice) return;
    this.voice = undefined;
    if (this.waiting) {
      this.turnOver();
    } else if (voice.turn === this.order.current) {
      // The next one is late, or there is none.
      if (this.order.forward()) void this.arrange();
      else this.pause();
    }
  };

  private async fetch(id: string, signal: AbortSignal): Promise<Loaded> {
    const { output } = this;
    if (!output) throw new Error('No track is played before the first press of Play');
    const decode = async () => {
      const file = await fetchAudio(id, signal);
      signal.throwIfAborted(); // to decode is what costs
      return output.context.decodeAudioData(file);
    };
    const [audio, beats] = await Promise.all([decode(), fetchBeats(id, signal), output.ready]);
    return { audio, beats };
  }

  private track(id: string): Track | undefined {
    return this.state.library?.tracks.find((track) => track.id === id);
  }

  private show() {
    const { current, hasPrevious } = this.order;
    this.change({ track: current && this.track(current.id), hasPrevious });
  }

  private change(changes: Partial<PlayerState>) {
    this.state = { ...this.state, ...changes };
    for (const listener of this.listeners) listener();
  }
}
