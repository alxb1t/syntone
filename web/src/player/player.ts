import type { PulseStrength } from '../parts';
import {
  fetchAudio,
  fetchBeats,
  fetchLibrary,
  type Library,
  saveLiked,
  saveNotForMe,
  savePulse,
  saveSelection,
  type Track,
} from './library';
import type { Guest, Playable, Turns } from './guest';
import { keep, kept } from './kept';
import { InTurn } from './in-turn';
import { Likes } from './likes';
import { gainFor } from './loudness';
import { Order, type Turn } from './order';
import { Output } from './output';
import { DEPTHS } from './pulse';
import { chosen, isSame, type Selection, thatExists } from './selection';
import { Shelf } from './shelf';
import { goOn, isOver, type Sitting } from './sitting';
import { soon } from './soon';
import { type Loaded, Voice, type VoiceOptions } from './voice';

/** What the pages show. */
export interface PlayerState {
  /** Undefined until the server has answered. */
  library: Library | undefined;
  /** The server did not answer, or not with the library. It is asked again. */
  isAway: boolean;
  /** The one that plays, or would with a press of Play. Undefined when nothing matches the selection. */
  track: Playable | undefined;
  /** It is one of an audition, and the music waits. */
  isAudition: boolean;
  /** At the last press of Play it could not be played, and neither could another in its place. */
  isBroken: boolean;
  /** How long the track before it takes to fade into this one, in seconds. */
  fade: number;
  /** Whether a track played before this one. */
  hasPrevious: boolean;
  /** What was asked for last. The sound comes once the track is fetched and decoded. */
  playing: boolean;
  pulse: PulseStrength;
  /** 0 to 100. */
  volume: number;
  /** Counts the verdicts given here that the server has saved, for whoever shows them too. */
  judged: number;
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
/** From a failure to load the library to the next try, in milliseconds. It doubles each time, up to the longest. */
const RETRY = 1000;
const LONGEST_RETRY = 30_000;

const isVolume = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 100;
const isSitting = (value: unknown): value is Sitting => {
  const { played, last } = (value ?? {}) as Partial<Sitting>;
  return Number.isFinite(played) && Number.isFinite(last);
};

/** Plays the library without an end. There is one for the whole app, above its places. */
export class Player {
  private state: PlayerState = {
    library: undefined,
    isAway: false,
    track: undefined,
    isAudition: false,
    isBroken: false,
    fade: FADE,
    hasPrevious: false,
    playing: false,
    pulse: 'Medium',
    volume: kept('volume', isVolume) ?? 100,
    judged: 0,
  };
  private readonly listeners = new Set<() => void>();
  /** The order of the music. */
  private readonly music = new Order();
  /** An audition's, while there is one. */
  private guest: Guest | undefined;
  /** By which it plays now: one of those two. */
  private order: Turns = this.music;
  /** The turn of the music that an audition has interrupted, and where in its track that was, in seconds. */
  private interrupted: { turn: Turn; from: number } | undefined;
  /** Whether the music plays again after the audition. */
  private goesOn = false;
  /** Silence was asked for last: by Pause, or by the browser. A track that cannot be played was silenced by nobody. */
  private isSilenced = false;
  private output: Output | undefined;
  /** Only the current track and the next one stay there: a decoded one is large. */
  private readonly shelf = new Shelf((id, signal) => this.fetch(id, signal));
  /** All that sound, those that fade out too, and the next one. */
  private readonly voices = new Set<Voice>();
  /** The one that sounds as the current track. While that is on its way here, it is the one before. */
  private voice: Voice | undefined;
  /** The next one, which starts by the audio clock when the current one ends. */
  private waiting: Voice | undefined;
  /** Calls off the timer for that start. */
  private callOff: (() => void) | undefined;
  /** Counts the calls of `arrange`, so that one still waiting for a track knows that there was another since. */
  private arrangement = 0;
  private sitting = goOn(kept('sitting', isSitting) ?? { played: 0, last: 0 }, Date.now());
  /** The time of the audio context up to which the sitting is counted. */
  private counted = 0;
  private readonly likes = new Likes(
    async (id, liked) => {
      await saveLiked(id, liked);
      this.savedVerdict();
    },
    (id, liked) => {
      this.showLiked(id, liked);
    },
  );
  private readonly selections = new InTurn('The selection', saveSelection);
  private readonly pulses = new InTurn('The pulse', savePulse);
  /** The library is being read. */
  private isReading = false;
  /** Counts what may have changed it there. The answer to a read that began before the last of them is old. */
  private changes = 0;
  /** Those that another page or app took out of the library, while they may be playing here, or be gone back to. */
  private readonly gone = new Map<string, Playable>();

  readonly getState = () => this.state;

  /** Whole seconds of sound in this sitting. Apart from the state, so that a page without the clock rests. */
  readonly getPlayed = () => Math.floor(this.sitting.played);

  /** Where the current track is, in whole seconds from its start. Apart from the state too. */
  readonly getPlace = () => {
    const { voice, counted } = this;
    const { current } = this.order;
    return Math.floor(
      voice?.turn === current ? (voice?.placeAt(counted) ?? 0) : (current?.from ?? 0),
    );
  };

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Goes on until the library is there. */
  readonly load = async () => {
    let saved: Library | undefined;
    this.isReading = true;
    for (let time = RETRY; !saved; time = Math.min(2 * time, LONGEST_RETRY)) {
      try {
        saved = await this.read();
      } catch (error) {
        console.error('The library cannot be read', error);
        this.change({ isAway: true });
        await soon(time);
      }
    }
    this.isReading = false;
    const library = { ...saved, selection: thatExists(saved.selection, saved) };
    this.orderFrom(library);
    if (!this.music.current) this.music.forward();
    this.change({ library, isAway: false, pulse: library.pulse });
    this.setDepth(); // an audition may sound already
    this.show();
  };

  /**
   * For whoever knows that the library has changed: takes over its tracks. The sound goes on, and the selection and the
   * pulse stay as they are on this page. When it cannot be read everything stays, until the next call.
   */
  readonly readAgain = async () => {
    this.changes++;
    if (this.isReading) return; // that read goes on until it has this too
    this.isReading = true;
    try {
      this.takeOver(await this.read());
    } catch (error) {
      console.error('The library cannot be read again', error);
    } finally {
      this.isReading = false;
    }
  };

  readonly play = () => {
    if (!this.state.track) return;
    this.isSilenced = false;
    this.change({ playing: true, isBroken: false });
    // Not before a press: browsers block the sound of a page until then.
    this.output ??= new Output(this.state.volume, () => {
      this.isSilenced = true;
      this.change({ playing: false });
    });
    this.output.play();
    void this.arrange();
  };

  readonly pause = () => {
    this.isSilenced = true;
    this.change({ playing: false });
    this.output?.pause();
  };

  /** The guest plays, in the place of the music, which waits where it is. `change` is what a press does to it. */
  readonly audition = (guest: Guest, change: () => void) => {
    this.follow(() => {
      if (!this.guest) this.interrupt();
      this.guest = this.order = guest;
      change();
    });
    this.play();
  };

  /** What changes the guest without a press of Play: the sound goes with it if it is on, and paused it stays so. */
  readonly changeAudition = (change: () => void) => {
    if (this.guest) this.follow(change);
    else change();
  };

  /**
   * The music goes on where it was, if it played. When the audition was paused it stays silent, unless it ends `byPress`:
   * a verdict makes sound. Of the tracks that were `removed` the music plays none, also when no audition had begun.
   */
  readonly endAudition = (removed: readonly string[], byPress: boolean) => {
    const remove = () => {
      for (const id of removed) this.music.remove(id);
    };
    if (!this.guest) {
      if (removed.length > 0) this.go(remove);
      return;
    }
    const { isSilenced } = this;
    this.pause();
    this.follow(() => {
      this.guest = undefined;
      this.order = this.music;
      remove();
    });
    if (this.goesOn && (byPress || !isSilenced)) this.play();
  };

  /** The server did not take it that this one was removed: the music may play it again, if the library here has it. */
  readonly putBack = (id: string) => {
    const { library } = this.state;
    if (!library) return;
    const known = new Set([...this.music.tracks, id]);
    this.go(() => {
      this.music.tracks = chosen(library)
        .map((track) => track.id)
        .filter((other) => known.has(other));
      if (!this.music.current) this.music.forward(); // it was the only one
    });
  };

  // Without a track there is nothing to skip, though there may be a history: spec.md, section 5.3.
  readonly next = () => {
    if (!this.state.track) return;
    if (this.guest) {
      this.guest.toNext();
      return;
    }
    this.go(() => {
      this.music.forward();
    });
  };

  readonly previous = () => {
    if (!this.state.track) return;
    if (this.guest) {
      this.guest.toPrevious();
      return;
    }
    this.go(() => {
      this.music.back();
    });
  };

  /** It goes on with another track of the new selection, unless the one that plays is the only one there. */
  readonly choose = (selection: Selection) => {
    if (!this.state.library || isSame(selection, this.state.library.selection)) return;
    const library = { ...this.state.library, selection };
    this.go(() => {
      this.change({ library });
      this.orderFrom(library);
      const isAlone = this.music.tracks.every((id) => id === this.music.current?.id);
      if (!isAlone) this.music.forward();
    });
    void this.selections.save(selection);
  };

  readonly setPulse = (pulse: PulseStrength) => {
    this.change({ pulse });
    this.setDepth();
    void this.pulses.save(pulse);
  };

  readonly setVolume = (volume: number) => {
    this.change({ volume });
    this.output?.setVolume(volume);
    keep('volume', volume);
  };

  /** It shows at once, and shows again what the server has when that could not save it. */
  readonly setLiked = (id: string, liked: boolean) => {
    const before = this.track(id)?.liked;
    if (before === undefined || before === liked) return;
    this.showLiked(id, liked);
    void this.likes.save(id, liked, before);
  };

  /** The track leaves the library for good, so only once the server has saved it. */
  readonly notForMe = async (id: string) => {
    try {
      await saveNotForMe(id);
      this.savedVerdict();
    } catch (error) {
      console.error('The track was not removed', error);
      return;
    }
    const { library } = this.state;
    if (!library) return;
    this.go(() => {
      this.music.remove(id);
      this.change({
        library: { ...library, tracks: library.tracks.filter((track) => track.id !== id) },
      });
    });
  };

  /**
   * Counts what sounded since the last call. The page calls it a few times a second, to show it and to keep it; one
   * that calls it late counts no less.
   */
  readonly count = () => {
    const now = this.output?.context.currentTime ?? 0;
    // While a track is on its way here, time goes on without a sound.
    const from = Math.max(this.counted, Math.min(...[...this.voices].map(({ at }) => at)));
    this.counted = now;
    const sounded = Math.max(0, now - from);
    const time = Date.now();
    if (isOver(this.sitting, time, sounded)) {
      this.music.forget();
      this.show();
    }
    const sitting = goOn(this.sitting, time, sounded);
    if (sitting === this.sitting) return;
    this.sitting = sitting;
    // Another page of the app may be the one that sounds: this one keeps nothing then.
    if (sounded > 0) keep('sitting', sitting);
    this.tell();
  };

  /** What the server has, with all that was saved before the answer came. */
  private async read(): Promise<Library> {
    let changes: number;
    let saved: Library;
    do {
      ({ changes } = this);
      saved = await fetchLibrary();
    } while (changes !== this.changes);
    return saved;
  }

  private takeOver(saved: Library) {
    const { library: before } = this.state;
    if (!before) return;
    const tracks = saved.tracks.map((track) => ({
      ...track,
      liked: this.likes.unsaved(track.id) ?? track.liked,
    }));
    const library = { ...saved, tracks, selection: before.selection };
    for (const track of before.tracks) this.gone.set(track.id, track);
    for (const { id } of tracks) this.gone.delete(id);
    this.change({ library });
    this.go(() => {
      this.orderFrom(library);
      if (!this.music.current) this.music.forward(); // nothing matched until now
    });
  }

  private setDepth() {
    for (const voice of this.voices) voice.setDepth(DEPTHS[this.state.pulse]);
  }

  private savedVerdict() {
    this.changes++;
    this.change({ judged: this.state.judged + 1 });
  }

  private showLiked(id: string, liked: boolean) {
    if (!this.state.library) return;
    const track = this.track(id);
    if (track && !this.inLibrary(id)) this.gone.set(id, { ...track, liked });
    const tracks = this.state.library.tracks.map((track) =>
      track.id === id ? { ...track, liked } : track,
    );
    const library = { ...this.state.library, tracks };
    this.change({ library });
    this.go(() => {
      this.orderFrom(library); // under Favourites that is one more, or one less
    });
  }

  /** The order chooses from the tracks of the selection. */
  private orderFrom(library: Library) {
    this.music.tracks = chosen(library).map(({ id }) => id);
  }

  /** Changes the order of the music, and the sound with it, unless that is an audition's now. */
  private go(change: () => void) {
    if (this.guest) {
      change();
      this.show();
    } else {
      this.follow(change);
    }
  }

  /** An audition takes the place of the music. */
  private interrupt() {
    const { voice, output } = this;
    // It may have been interrupted before, and not have come back to its sound since.
    if (output && voice && voice.turn === this.music.current) {
      this.interrupted = { turn: voice.turn, from: voice.placeAt(output.context.currentTime) };
    }
    this.goesOn = this.state.playing;
  }

  /** Changes the order because of a press, and the sound with it. */
  private follow(change: () => void) {
    // The next track may sound already, with the browser about to say so.
    const { context } = this.output ?? {};
    if (context && this.waiting?.startsBy(context.currentTime)) this.turnOver();
    const { current } = this.order;
    change();
    if (context && !this.state.playing && this.order.current !== current) {
      // Play is to start with the new track, not with the rest of the old one. That may still be heard for a moment
      // when Pause was only just pressed.
      this.voice = undefined;
      this.takeWaiting();
      const heard = context.state === 'running';
      for (const voice of this.voices) {
        if (heard) voice.hush();
        else voice.drop();
      }
    }
    if (this.order.current !== current) this.change({ isBroken: false });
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
    if (this.waiting && this.waiting.turn !== this.order.next()) this.takeWaiting()?.drop();
    const { output } = this;
    if (!output) return;

    while (!this.voice || this.voice.turn !== this.order.current) {
      const turn = this.order.current;
      if (!turn) {
        // None can be played: the next press of Play tries them again. Or there is none.
        this.order.forward();
        this.show();
        this.change({ playing: false, isBroken: cannot.size > 0 });
        this.voice = undefined;
        for (const voice of this.voices) voice.leave(output.context.currentTime + LEAD, FADE);
        output.pause(LEAD + FADE);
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
        const { fade = FADE } = turn;
        const fadeIn = this.voices.size > 0 ? fade : SOFT;
        this.voice = undefined;
        for (const voice of this.voices) voice.leave(at, fade);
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
      this.waiting = this.sound(output, turn, loaded, when);
      this.callOff = output.at(when.at, () => {
        this.turnOver();
      });
    }
  }

  /** The next track has started: it is the current one now. */
  private turnOver() {
    this.voice = this.takeWaiting();
    this.order.forward();
    this.show(this.voice?.fadeIn);
    void this.arrange();
  }

  /** It waits no longer, and its timer goes too: that would keep the audio in memory. */
  private takeWaiting(): Voice | undefined {
    const { waiting } = this;
    this.callOff?.();
    this.waiting = this.callOff = undefined;
    return waiting;
  }

  private sound(
    { input }: Output,
    turn: Turn,
    loaded: Loaded,
    when: Pick<VoiceOptions, 'at' | 'fadeIn'>,
  ): Voice {
    const gain = gainFor(this.track(turn.id)?.loudness ?? null);
    const depth = DEPTHS[this.state.pulse];
    const from = turn.from ?? this.interruptedAt(turn);
    const voice = new Voice(turn, loaded, { gain, depth, from, ...when }, input, this.ended);
    this.voices.add(voice);
    return voice;
  }

  /** Only the first turn of the music after an audition can be the one that goes on. */
  private interruptedAt(turn: Turn): number {
    const { interrupted } = this;
    this.interrupted = undefined;
    return interrupted?.turn === turn ? interrupted.from : 0;
  }

  private readonly ended = (voice: Voice) => {
    this.count();
    this.voices.delete(voice);
    if (voice !== this.voice) return;
    this.voice = undefined;
    if (this.waiting) {
      this.turnOver();
    } else if (voice.turn === this.order.current) {
      // The next one is late, or there is none.
      this.order.forward();
      void this.arrange();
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
    const [audio, beats] = await Promise.all([decode(), fetchBeats(id, signal), output.ready()]);
    return { audio, beats };
  }

  private track(id: string): Playable | undefined {
    return this.inLibrary(id) ?? this.gone.get(id) ?? this.guest?.track(id);
  }

  private inLibrary(id: string): Track | undefined {
    return this.state.library?.tracks.find((track) => track.id === id);
  }

  /** `fade` is the one with which the current track comes. It counts only when that is another one than before. */
  private show(fade = FADE) {
    const { current, hasPrevious } = this.order;
    const isOther = current?.id !== this.state.track?.id;
    this.change({
      track: current && this.track(current.id),
      isAudition: !!this.guest,
      fade: isOther ? fade : this.state.fade,
      hasPrevious,
    });
  }

  private change(changes: Partial<PlayerState>) {
    this.state = { ...this.state, ...changes };
    this.tell();
  }

  private tell() {
    for (const listener of this.listeners) listener();
  }
}
