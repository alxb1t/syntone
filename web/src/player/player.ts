import type { PulseStrength } from '../parts';
import { Catalogue, type CatalogueState } from './catalogue';
import type { Guest, Playable, Turns } from './guest';
import { keep, kept } from './kept';
import { fetchAudio, fetchBeats, TrackFault } from './library';
import { gainFor } from './loudness';
import { Order, type Turn } from './order';
import { Output } from './output';
import { DEPTHS } from './pulse';
import { asBefore, marked } from './same';
import { isSame, type Selection } from './selection';
import { SessionClock } from './session-clock';
import { Shelf } from './shelf';
import { type Loaded, Voice, type VoiceOptions } from './voice';

/** What the pages show. */
export interface PlayerState extends CatalogueState {
  /** The one that plays, or would with a press of Play. Undefined when nothing matches the selection. */
  track: Playable | undefined;
  /** It is one of an audition, and the music waits. */
  isAudition: boolean;
  /** At the last press of Play it could not be played, and neither could another in its place. */
  isBroken: boolean;
  /** When it is broken: the server had a part in it, and not the tracks alone. */
  isByServer: boolean;
  /** The tracks that were passed over by a fault of their own, the first one first, until that was seen. */
  cannotPlay: ReadonlySet<string>;
  /** How long the track before it takes to fade into this one, in seconds. */
  fade: number;
  /** Whether a track played before this one. */
  hasPrevious: boolean;
  /** What was asked for last. The sound comes once the track is fetched and decoded. */
  playing: boolean;
  /** That of the mood of the current track. */
  pulse: PulseStrength;
  /** 0 to 100. */
  volume: number;
}

/** For a mood that says nothing, and for an audition before the library is there. */
const USUAL: PulseStrength = 'Medium';

/**
 * From the press to the sound, in seconds. By then the audio thread has the voice: a track that started late would be
 * beside its pulse.
 */
const LEAD = 0.1;
/** The fade from one track to another after a press, in seconds. */
const FADE = 1;
/** The fade in of a track that starts out of silence: only so that it does not click. */
const SOFT = 0.02;

/**
 * A track that is shorter than this, in seconds, is small: 7 MB at most. The one after it is not to wait until the one
 * before it has faded out, as it would come too late for the end of this one. Make has none that is so short.
 */
const SHORT = 20;

/** After so long a pause no track stays in memory, in milliseconds. */
const LONG_PAUSE = 5 * 60_000;

const isVolume = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 100;

/** What joins a listener to these, and gives back what takes it away again. */
const joins = (listeners: Set<() => void>) => (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * Plays the library without an end. There is one for the whole app, above its places. What the library is, and what
 * becomes of a change of it, it leaves to the catalogue.
 */
export class Player {
  private readonly catalogue = new Catalogue({
    tell: (changes) => {
      const isFirst = !this.state.library && changes.library;
      this.change(changes);
      if (!isFirst) return;
      this.fillOrder();
      this.show();
    },
    rearrange: (change, { out = [], back }) => {
      this.go(() => {
        change();
        for (const id of out) this.music.remove(id);
        if (back !== undefined) this.music.putBack(back);
        this.fillOrder();
      });
    },
    leaves: (id) => this.leaving.set(id, this.state.playing),
    hasLeft: (id, isBack) => {
      if (this.leaving.get(id) && isBack) this.comesBack = id;
      this.leaving.delete(id);
    },
    guestTrack: (id) => this.guest?.track(id),
  });
  private state: PlayerState = {
    ...this.catalogue.state,
    track: undefined,
    isAudition: false,
    isBroken: false,
    isByServer: false,
    cannotPlay: new Set(),
    fade: FADE,
    hasPrevious: false,
    playing: false,
    pulse: USUAL,
    volume: kept('volume', isVolume) ?? 100,
  };
  private readonly listeners = new Set<() => void>();
  private readonly timeListeners = new Set<() => void>();
  /** What those were told last, in whole seconds. */
  private told = { played: NaN, place: NaN };
  /** The order of the music. */
  private readonly music = new Order();
  /** An audition's, while there is one. */
  private guest: Guest | undefined;
  /** By which it plays now: one of those two. */
  private order: Turns = this.music;
  /**
   * By the order: its turn that is to go on from a place in its track, in seconds. For the music that is so after an
   * audition and a seek, and for both after a long pause.
   */
  private readonly interrupted = new WeakMap<Turns, { turn: Turn; from: number }>();
  /** Whether the music plays again after the audition. */
  private goesOn = false;
  /**
   * Those that are not for me since a press that is being saved. With each, whether it was pressed while the music played,
   * and nobody has asked for silence since.
   */
  private readonly leaving = new Map<string, boolean>();
  /**
   * The one of them that was refused last. It sounds again if the music, which has stopped, finds no other that can be
   * played: docs/design/spec.md, section 2.
   */
  private comesBack: string | undefined;
  /** Silence was asked for last: by Pause, or by the browser. A track that cannot be played was silenced by nobody. */
  private isSilenced = false;
  private output: Output | undefined;
  /** Runs during a pause. At its end the player rests. */
  private pauseTimer: ReturnType<typeof setTimeout> | undefined;
  /** As before the first press of Play: nothing is loaded until the next one. */
  private isResting = false;
  private readonly shelf = new Shelf(
    (id, signal) => this.fetch(id, signal),
    (id) => (this.catalogue.track(id)?.length ?? Infinity) < SHORT,
  );
  /** The tracks of the current turn and of the next one, as far as they are to be in memory. */
  private needed: readonly string[] = [];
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
  private readonly clock: SessionClock = new SessionClock(() => {
    this.count();
  });
  /** The time of the audio context up to which the sitting is counted. */
  private counted = 0;

  readonly getState = () => this.state;

  /** Whole seconds of sound in this sitting. Apart from the state, so that a page without the clock rests. */
  readonly getPlayed = () => Math.floor(this.clock.played);

  /** Where the current track is, in whole seconds from its start. Apart from the state too. */
  readonly getPlace = () => {
    const { voice, counted } = this;
    const { current } = this.order;
    if (voice && voice.turn === current) return Math.floor(voice.placeAt(counted));
    return Math.floor(current ? this.startOf(current) : 0);
  };

  /** For the state. That time goes by changes nothing of it, and tells nobody here. */
  readonly subscribe = joins(this.listeners);

  /** For `getPlayed` and `getPlace`: whenever one of them is another second. */
  readonly subscribeToTime = joins(this.timeListeners);

  /** From now on the sitting is kept, and comes to its end, until what it gives back is called. */
  readonly startClock = () => this.clock.start();

  // What is done with the library is the catalogue's own. The pages and the audition know the player alone.
  readonly load = this.catalogue.load;
  readonly readAgain = this.catalogue.readAgain;
  readonly setLiked = this.catalogue.setLiked;
  readonly setCategory = this.catalogue.setCategory;
  readonly setMood = this.catalogue.setMood;
  readonly rename = this.catalogue.rename;
  readonly forgetNotSaved = this.catalogue.forgetNotSaved;
  readonly notForMe = this.catalogue.notForMe;
  readonly bringBack = this.catalogue.bringBack;
  readonly deleteTrack = this.catalogue.deleteTrack;
  readonly verdictGiven = this.catalogue.verdictGiven;
  readonly verdictAnswered = this.catalogue.verdictAnswered;
  readonly putBack = this.catalogue.putBack;

  readonly play = () => {
    if (!this.state.track) {
      for (const id of this.leaving.keys()) this.leaving.set(id, true);
      return;
    }
    this.isSilenced = false;
    this.isResting = false;
    if (!this.guest) this.comesBack = undefined;
    this.change({ playing: true, isBroken: false });
    // Not before a press: browsers block the sound of a page until then.
    this.output ??= new Output(
      this.state.volume,
      () => {
        this.silence();
      },
      (isRunning) => {
        this.clock.run(isRunning);
        clearTimeout(this.pauseTimer);
        if (!isRunning) {
          this.pauseTimer = setTimeout(() => {
            this.rest();
          }, LONG_PAUSE);
        }
      },
    );
    this.output.play();
    void this.arrange();
  };

  readonly pause = () => {
    this.silence();
    this.output?.pause();
  };

  /** The guest plays, in the place of the music, which waits where it is. `change` is what a press does to it. */
  readonly audition = (guest: Guest, change: () => void) => {
    this.follow(() => {
      if (!this.guest) {
        this.interrupt();
        this.goesOn = this.state.playing;
      }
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
    const isOther = this.catalogue.takeVerdicts(removed);
    const remove = () => {
      for (const id of removed) this.music.remove(id);
      this.fillOrder();
    };
    if (!this.guest) {
      if (isOther) this.go(remove);
      return;
    }
    const maySound = byPress || !this.isSilenced;
    if (!maySound) this.staySilent();
    this.change({ playing: false });
    this.output?.pause();
    this.follow(() => {
      this.guest = undefined;
      this.order = this.music;
      remove();
    });
    if (this.goesOn && maySound) this.play();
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

  /** The current track goes on from this place, in seconds from its start. Paused it stays so. */
  readonly seek = (from: number) => {
    if (!this.state.track) return;
    if (this.guest) {
      this.guest.seek(from);
      return;
    }
    this.go(() => {
      this.music.again();
      const { current: turn } = this.music;
      if (turn) this.interrupted.set(this.music, { turn, from });
    });
  };

  /**
   * Plays this one now, from its start, also when it is not in the selection. After it the selection goes on, with the
   * track that was the next one before.
   */
  readonly playTrack = (id: string) => {
    if (!this.catalogue.track(id)) return;
    this.go(() => {
      this.music.put(id);
    });
    this.play();
  };

  /** It goes on with another track of the new selection, unless the one that plays is the only one there. */
  readonly choose = (selection: Selection) => {
    const { library } = this.state;
    if (!library) return;
    if (isSame(selection, library.selection)) {
      this.catalogue.select(selection);
      return;
    }
    this.go(() => {
      this.catalogue.select(selection);
      this.music.tracks = this.catalogue.toPlay;
      const isAlone = this.music.tracks.every((id) => id === this.music.current?.id);
      if (!isAlone) this.music.forward();
    });
  };

  /** For every track of the mood that the current one has. */
  readonly setPulse = (pulse: PulseStrength) => {
    const { library, track, pulse: before } = this.state;
    if (!library || !track || pulse === before) return;
    this.catalogue.setPulse(track.mood, pulse, before);
  };

  readonly setVolume = (volume: number) => {
    this.change({ volume });
    this.output?.setVolume(volume);
    keep('volume', volume);
  };

  /** What the notice has told until now was seen. */
  readonly noticeSeen = () => {
    this.change({ cannotPlay: new Set() });
    this.catalogue.notSavedSeen();
  };

  /** It did not answer for a while. What stopped by that may be played now: the next press of Play tells. */
  readonly serverIsBack = () => {
    if (this.state.isBroken && this.state.isByServer) this.change({ isBroken: false });
  };

  /** By Pause, or by the browser. */
  private silence() {
    this.isSilenced = true;
    if (!this.guest) this.staySilent(); // at the end of an audition it is seen whether that was paused
    this.change({ playing: false });
  }

  /** What is refused from now on does not sound again by itself. */
  private staySilent() {
    for (const id of this.leaving.keys()) this.leaving.set(id, false);
    this.comesBack = undefined;
  }

  private pulseOf({ mood }: Pick<Playable, 'mood'>): PulseStrength {
    return this.state.library?.pulses[mood] ?? USUAL;
  }

  /** Two that fade into each other may be of two moods. One that has just left the library fades out as it was. */
  private setDepths() {
    for (const voice of this.voices) {
      const track = this.catalogue.track(voice.turn.id);
      if (track) voice.setDepth(DEPTHS[this.pulseOf(track)]);
    }
  }

  /** The order chooses from these now. When none was the current one, as nothing matched until now, there is one again. */
  private fillOrder() {
    this.music.tracks = this.catalogue.toPlay;
    if (!this.music.current) this.music.forward();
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

  /** What sounds as the current track is to go on from here later. */
  private interrupt() {
    const { voice, output } = this;
    // It may have been interrupted before, and not have come back to its sound since.
    if (output && voice && voice.turn === this.order.current) {
      const from = voice.placeAt(output.context.currentTime);
      this.interrupted.set(this.order, { turn: voice.turn, from });
    }
  }

  /**
   * After a long pause. The timer may be late, and come when the music plays again: that it does not touch. The browser
   * keeps what a voice has, so those go too.
   */
  private rest() {
    if (this.state.playing || this.output?.context.state === 'running') return;
    this.catchUp();
    this.isResting = true;
    this.interrupt();
    void this.arrange(); // one that waits for a track gives up
    this.need();
    this.dropAll();
  }

  /** The next track may sound already, with the browser about to say so. */
  private catchUp() {
    const { context } = this.output ?? {};
    if (context && this.waiting?.startsBy(context.currentTime)) this.turnOver();
  }

  /** While nothing is heard, as that is a click. Play starts the current track anew then. */
  private dropAll() {
    this.voice = undefined;
    this.takeWaiting();
    for (const voice of this.voices) voice.drop();
  }

  /** Changes the order because of a press, and the sound with it. */
  private follow(change: () => void) {
    this.catchUp();
    const { context } = this.output ?? {};
    const { current } = this.order;
    change();
    if (context && !this.state.playing && this.order.current !== current) {
      // Play is to start with the new track, not with the rest of the old one. That may still be heard for a moment
      // when Pause was only just pressed.
      if (context.state === 'running') {
        this.voice = undefined;
        this.takeWaiting();
        for (const voice of this.voices) voice.hush();
      } else {
        this.dropAll();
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
    let isByServer = false;
    /** Undefined when it cannot be played. */
    const load = async ({ id }: Turn) => {
      this.need(this.order.current, this.order.next(cannot));
      try {
        const loaded = await this.shelf.get(id);
        this.markCannotPlay(id, false);
        return loaded;
      } catch (error) {
        if (!outdated()) {
          console.error(`${this.catalogue.track(id)?.name ?? id} cannot be played`, error);
          if (error instanceof TrackFault) this.markCannotPlay(id, true);
          else isByServer = true;
        }
        cannot.add(id);
        return undefined;
      }
    };

    this.show();
    // It waits for the end of the current one, so it is to come after that one too.
    const isInPlace =
      this.waiting?.turn === this.order.next() && this.voice?.turn === this.order.current;
    if (!isInPlace) this.takeWaiting()?.drop();
    const { output } = this;
    if (!output || this.isResting) return;

    while (!this.voice || this.voice.turn !== this.order.current) {
      const turn = this.order.current;
      if (!turn) {
        // None can be played: the next press of Play tries them again. Or there is none.
        this.order.forward();
        this.show();
        if (!this.guest) this.comesBack = undefined;
        // What stopped by the tracks' fault did not stop by the server, though that does not answer now.
        if (this.state.isBroken && !this.state.isByServer) isByServer = false;
        // Without a track for the next press the notice still tells of this one, when it cannot name the track.
        const isTold = this.order.current !== undefined || (this.state.playing && isByServer);
        const isBroken = cannot.size > 0 && isTold;
        this.change({ playing: false, isBroken, isByServer });
        this.voice = undefined;
        this.need();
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
        // It can be played, and waits for Play, which comes here again. Only one that was refused waits for nobody.
        if (this.state.isBroken) this.change({ isBroken: false });
        if (this.guest) return;
        const isBack = turn.id === this.comesBack && !isByServer;
        this.comesBack = undefined;
        if (isBack) this.play();
        return;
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

  private markCannotPlay(id: string, isSo: boolean) {
    const cannotPlay = marked(this.state.cannotPlay, id, isSo);
    if (cannotPlay !== this.state.cannotPlay) this.change({ cannotPlay });
  }

  /**
   * The tracks of these turns stay in memory, or come there as soon as there is a place: what still sounds has its own
   * until it has faded out. The first is the current one, which does not wait for that.
   */
  private need(...turns: (Turn | undefined)[]) {
    this.needed = turns.flatMap((turn) => (turn ? [turn.id] : []));
    this.tidy();
  }

  private tidy() {
    this.shelf.keep(new Set([...this.voices].map(({ turn }) => turn.id)), this.needed);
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
    const track = this.catalogue.track(turn.id);
    const gain = gainFor(track?.loudness ?? null);
    const depth = DEPTHS[track ? this.pulseOf(track) : USUAL];
    const from = this.startOf(turn);
    // Only the first turn that sounds after an interruption can be the one that goes on.
    this.interrupted.delete(this.order);
    const voice = new Voice(turn, loaded, { gain, depth, from, ...when }, input, this.ended);
    this.voices.add(voice);
    return voice;
  }

  /** The place in its track at which a turn that does not sound yet is to start. */
  private startOf(turn: Turn): number {
    const interrupted = this.interrupted.get(this.order);
    return interrupted?.turn === turn ? interrupted.from : (turn.from ?? 0);
  }

  private readonly ended = (voice: Voice) => {
    this.count();
    this.voices.delete(voice);
    this.tidy();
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
    const failed = new AbortController();
    const off = AbortSignal.any([signal, failed.signal]);
    const decode = async () => {
      const file = await fetchAudio(id, off);
      off.throwIfAborted(); // to decode is what costs
      return output.context.decodeAudioData(file).catch((error: unknown) => {
        throw new TrackFault('Its audio cannot be decoded', { cause: error });
      });
    };
    const decoding = decode();
    try {
      const [audio, beats] = await Promise.all([decoding, fetchBeats(id, off), output.ready()]);
      return { audio, beats };
    } catch (error) {
      failed.abort();
      // Decoding goes on to its end all the same, and this has its place on the shelf until then.
      await decoding.catch(() => undefined);
      throw error;
    }
  }

  /** `fade` is the one with which the current track comes. It counts only when that is another one than before. */
  private show(fade = FADE) {
    const { current, hasPrevious } = this.order;
    const isOther = current?.id !== this.state.track?.id;
    this.change({
      track: current && this.catalogue.track(current.id),
      isAudition: !!this.guest,
      fade: isOther ? fade : this.state.fade,
      hasPrevious,
    });
  }

  /** What sounded since the last call, for the clock and the place. One that comes late counts no less. */
  private count() {
    const now = this.output?.context.currentTime ?? 0;
    // While a track is on its way here, time goes on without a sound.
    const from = Math.max(this.counted, Math.min(...[...this.voices].map(({ at }) => at)));
    this.counted = now;
    if (this.clock.add(Math.max(0, now - from))) {
      this.music.forget();
      this.show();
    }
    this.tellTime();
  }

  /** Tells nobody when nothing is another one than before. */
  private change(changes: Partial<PlayerState>) {
    const state = { ...this.state, ...changes };
    if (asBefore(this.state, state) !== this.state) {
      this.state = state;
      const { track, cannotPlay } = state;
      state.pulse = track ? this.pulseOf(track) : USUAL;
      if (changes.library) {
        this.setDepths();
        const left = [...cannotPlay].filter((id) =>
          state.library?.tracks.some((track) => track.id === id),
        );
        if (left.length < cannotPlay.size) state.cannotPlay = new Set(left);
      }
      for (const listener of this.listeners) listener();
    }
    this.tellTime(); // another track, or a seek, is another place
  }

  private tellTime() {
    const now = { played: this.getPlayed(), place: this.getPlace() };
    if (asBefore(this.told, now) === this.told) return;
    this.told = now;
    for (const listener of this.timeListeners) listener();
  }
}
