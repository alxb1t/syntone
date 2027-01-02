import type { PulseStrength } from '../parts';
import { isNotThere } from '../session/api';
import { ByTrack } from './by-track';
import {
  fetchAudio,
  fetchBeats,
  fetchLibrary,
  type Library,
  type RemovedTrack,
  saveBroughtBack,
  saveCategory,
  saveDeleted,
  saveLiked,
  saveMood,
  saveName,
  saveNotForMe,
  savePulse,
  saveSelection,
  type Track,
  TrackFault,
} from './library';
import type { Guest, Playable, Turns } from './guest';
import { keep, kept } from './kept';
import { InTurn } from './in-turn';
import { gainFor } from './loudness';
import { OneByOne } from './one-by-one';
import { Order, type Turn } from './order';
import { Output } from './output';
import { DEPTHS } from './pulse';
import { asBefore, listAsBefore } from './same';
import { chosen, isSame, type Selection, thatExists } from './selection';
import { SessionClock } from './session-clock';
import { Shelf } from './shelf';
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
  /** The tracks of which the last change could not be saved, the first one first. They show what the server has. */
  notSaved: ReadonlySet<string>;
  /** The last selection, or the last pulse of a mood, could not be saved. */
  isChoiceUnsaved: boolean;
  /** Counts the verdicts given here that the server has saved, and the tracks it has deleted, for whoever shows them too. */
  judged: number;
}

/** For a mood that says nothing, and for an audition before the library is there. */
const USUAL: PulseStrength = 'Medium';

/** What is changed of a track with one press. It shows before it is saved. */
type Own = Pick<Track, 'liked' | 'category' | 'mood'>;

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

/**
 * A track that is shorter than this, in seconds, is small: 7 MB at most. The one after it is not to wait until the one
 * before it has faded out, as it would come too late for the end of this one. Make has none that is so short.
 */
const SHORT = 20;

/** After so long a pause no track stays in memory, in milliseconds. */
const LONG_PAUSE = 5 * 60_000;

/** The one choice that is not of a mood. */
const SELECTION = Symbol('the selection');

const isVolume = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 100;

/** What joins a listener to these, and gives back what takes it away again. */
const joins = (listeners: Set<() => void>) => (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const without = <T extends { id: string }>(id: string, tracks: T[]) =>
  tracks.filter((track) => track.id !== id);

/** Plays the library without an end. There is one for the whole app, above its places. */
export class Player {
  private state: PlayerState = {
    library: undefined,
    isAway: false,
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
    notSaved: new Set(),
    isChoiceUnsaved: false,
    judged: 0,
  };
  private readonly listeners = new Set<() => void>();
  private readonly timeListeners = new Set<() => void>();
  /** What those were told last, in whole seconds. */
  private told = { played: NaN, place: NaN };
  /** All of the library. What is shown of it is without the tracks that are `leaving`. */
  private whole: Library | undefined;
  /**
   * Those that are not for me since a press that is being saved. They are in the list already. With each, whether the
   * list on the server has it, as far as is known: only when another page or app was first.
   */
  private readonly leaving = new Map<string, boolean>();
  /** Those of which that was refused, and not pressed again since. The server may have taken it all the same. */
  private readonly refused = new Set<string>();
  /** Those that are being brought back. */
  private readonly returning = new Set<string>();
  /** What was pressed about whether each track is in the library. */
  private readonly moves = new OneByOne();
  /** Those that an audition has said are not for me, until that was refused, or the library was read after its answer. */
  private outByVerdict: ReadonlySet<string> = new Set();
  /** Those of which a verdict of an audition is on its way, whatever it is. */
  private readonly judging = new Set<string>();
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
  /** Those of the `leaving` ones that were pressed while the music played. Since then nobody has asked for silence. */
  private readonly wanted = new Set<string>();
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
    (id) => (this.track(id)?.length ?? Infinity) < SHORT,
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
  private readonly own: { [K in keyof Own]: ByTrack<Own[K]> } = {
    liked: this.saver('liked', async (id, liked) => {
      await saveLiked(id, liked);
      if (liked) this.showChanged(id, { heard: true }); // and it stays so when the like is taken back
      this.savedVerdict();
    }),
    category: this.saver('category', saveCategory),
    mood: this.saver('mood', saveMood),
  };
  private readonly renames = new OneByOne();
  private readonly selections = new InTurn<Selection>(
    'The selection',
    (selection) => this.saveChoice(SELECTION, saveSelection(selection)),
    () => {
      this.choiceRefused(); // it stays as it is until the app is started again
    },
  );
  /** By mood, not by track. */
  private readonly pulses = new ByTrack<PulseStrength>(
    'The pulse of a mood',
    async (mood, pulse) => {
      await this.saveChoice(mood, savePulse(mood, pulse));
      this.saved();
    },
    (mood, pulse) => {
      this.showPulse(mood, pulse);
      this.choiceRefused();
    },
  );
  /** Counts the choices: each press of a selection, and of a pulse. */
  private choices = 0;
  /** For the selection, and for each mood by its name, which of them the last one was. */
  private readonly lastChoice = new Map<string | typeof SELECTION, number>();
  /** So many there were when it was told last that one could not be saved. */
  private choicesTold = 0;
  /** While the library is being read: whether it could be, once that is known. */
  private reading: Promise<boolean> | undefined;
  /** Counts what may have changed it there. The answer to a read that began before the last of them is old. */
  private changes = 0;
  /** Those that another page or app took out of the library, while they may be playing here, or be gone back to. */
  private readonly gone = new Map<string, Playable>();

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

  /** Goes on until the library is there. */
  readonly load = () => (this.reading = this.start());

  private async start() {
    let saved: Library | undefined;
    for (let time = RETRY; !saved; time = Math.min(2 * time, LONGEST_RETRY)) {
      try {
        saved = await this.read();
      } catch (error) {
        console.error('The library cannot be read', error);
        this.change({ isAway: true });
        await soon(time);
      }
    }
    this.whole = { ...saved, selection: thatExists(saved.selection, saved) };
    this.change({ library: this.whole, isAway: false });
    this.fillOrder();
    this.show();
    return true;
  }

  /**
   * For whoever knows that the library has changed: takes over its tracks. The sound goes on, and the selection
   * stays as it is on this page. False when it cannot be read: everything stays then, until the next call.
   */
  readonly readAgain = (): Promise<boolean> => {
    this.changes++; // a read that is under way goes on until it has this too
    return (this.reading ??= this.readOnce());
  };

  private async readOnce() {
    try {
      this.takeOver(await this.read());
      return true;
    } catch (error) {
      this.reading = undefined;
      console.error('The library cannot be read again', error);
      return false;
    }
  }

  readonly play = () => {
    if (!this.state.track) {
      for (const id of this.leaving.keys()) this.wanted.add(id);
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
    const remove = () => {
      this.outByVerdict = new Set(removed);
      for (const id of removed) this.music.remove(id);
      this.fillOrder();
    };
    if (!this.guest) {
      if (removed.length > 0 || this.outByVerdict.size > 0) this.go(remove);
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

  /** In an audition. Until the answer no reading of the library tells what has become of it. */
  readonly verdictGiven = (id: string) => {
    this.markNotSaved(id, false);
    this.judging.add(id);
  };

  /** The server has saved it, or may have. Another one on the same track may wait for that, if this is not the last. */
  readonly verdictAnswered = (id: string, isLast: boolean) => {
    if (isLast) this.judging.delete(id);
    void this.readAgain();
  };

  /**
   * The server did not take it that this one was removed: the music may play it again, if the library here has it, and
   * it is not being removed by another press.
   */
  readonly putBack = (id: string) => {
    this.takeIn(id);
    if (!this.inLibrary(id)) return;
    this.refused.add(id);
    this.showLibrary(
      () => ({}),
      () => {
        this.music.putBack(id);
      },
    );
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
    if (!this.track(id)) return;
    this.go(() => {
      this.music.put(id);
    });
    this.play();
  };

  /** It goes on with another track of the new selection, unless the one that plays is the only one there. */
  readonly choose = (selection: Selection) => {
    const { whole } = this;
    if (!whole) return;
    const save = () => {
      this.lastChoice.set(SELECTION, ++this.choices);
      void this.selections.save(selection);
    };
    if (isSame(selection, whole.selection)) {
      if (this.selections.isRefused) save();
      return;
    }
    this.go(() => {
      this.changeLibrary(() => ({ selection }));
      this.orderFromLibrary();
      const isAlone = this.music.tracks.every((id) => id === this.music.current?.id);
      if (!isAlone) this.music.forward();
    });
    save();
  };

  /** For every track of the mood that the current one has. */
  readonly setPulse = (pulse: PulseStrength) => {
    const { library, track, pulse: before } = this.state;
    if (!library || !track || pulse === before) return;
    this.showPulse(track.mood, pulse);
    this.lastChoice.set(track.mood, ++this.choices);
    void this.pulses.save(track.mood, pulse, before);
  };

  readonly setVolume = (volume: number) => {
    this.change({ volume });
    this.output?.setVolume(volume);
    keep('volume', volume);
  };

  readonly setLiked = (id: string, liked: boolean) => {
    this.setOwn(id, 'liked', liked);
  };

  readonly setCategory = (id: string, category: string) => {
    this.setOwn(id, 'category', category);
  };

  readonly setMood = (id: string, mood: string) => {
    this.setOwn(id, 'mood', mood);
  };

  /**
   * An empty name gives the track back the one it was given. It shows once the server has saved it. False when that
   * could not: nothing has changed then.
   */
  readonly rename = (id: string, name: string): Promise<boolean> => {
    this.markNotSaved(id, false);
    return this.renames.do(id, async () => {
      try {
        const now = await saveName(id, name);
        this.saved();
        this.showChanged(id, { name: now });
        return true;
      } catch (error) {
        console.error('The name was not saved', error);
        this.markNotSaved(id, true);
        return false;
      }
    });
  };

  /** Whoever was told has seen it, or says something else of the track now. */
  readonly forgetNotSaved = (id: string) => {
    this.markNotSaved(id, false);
  };

  /** What the notice has told until now was seen. */
  readonly noticeSeen = () => {
    this.change({ cannotPlay: new Set(), notSaved: new Set(), isChoiceUnsaved: false });
  };

  /** It did not answer for a while. What stopped by that may be played now: the next press of Play tells. */
  readonly serverIsBack = () => {
    if (this.state.isBroken && this.state.isByServer) this.change({ isBroken: false });
  };

  /**
   * The track leaves the library for the list of those that are not for me, before that is saved. When it cannot be, the
   * track is back where it was: docs/design/spec.md, section 2.
   */
  readonly notForMe = async (id: string) => {
    const track = this.track(id);
    const { whole } = this;
    if (!track || !whole || this.leaving.has(id)) return;
    if (this.state.playing) this.wanted.add(id);
    this.markNotSaved(id, false);
    this.refused.delete(id);
    const isListed = whole.not_for_me.some((other) => other.id === id);
    this.leaving.set(id, isListed);
    const { name, category, mood } = track;
    // Until the library is read again the time is the one of this page.
    const removed = { id, name, category, mood, removed_at: new Date().toISOString() };
    this.showLibrary(
      ({ not_for_me }) => ({ not_for_me: [removed, ...without(id, not_for_me)] }),
      () => {
        this.music.remove(id);
      },
    );
    await this.moves.do(id, async () => {
      try {
        await saveNotForMe(id);
        this.leaving.delete(id);
        this.wanted.delete(id);
        this.changeLibrary(({ tracks }) => ({ tracks: without(id, tracks) }));
        this.saved();
        this.savedVerdict();
      } catch (error) {
        console.error('The track was not removed', error);
        this.notRemoved(id, isNotThere(error));
      }
    });
  };

  /**
   * The track that was not for me is in the library again, as it was. False when the server could not save it, or the
   * library could not be read with it: it stays in the list then, and can be brought back once more.
   */
  readonly bringBack = async (id: string): Promise<boolean> => {
    this.markNotSaved(id, false);
    this.takeIn(id);
    this.returning.add(id);
    const isBack = await this.moves.do(
      id,
      async () =>
        (await this.isDone(saveBroughtBack(id), 'The track was not brought back')) &&
        (await this.readAgain()),
    );
    this.returning.delete(id);
    return isBack;
  };

  /**
   * The track that is not for me is deleted for good, with its audio. False when the server could not do that: nothing
   * has changed then.
   */
  readonly deleteTrack = (id: string): Promise<boolean> =>
    this.moves.do(id, async () => {
      if (!(await this.isDone(saveDeleted(id), 'The track was not deleted'))) return false;
      this.takeOut(id);
      return true;
    });

  /** The server did not save that this track is not for me, and may not know it any more. */
  private notRemoved(id: string, isUnknown: boolean) {
    const isListed = this.leaving.get(id);
    this.leaving.delete(id);
    const isWanted = this.wanted.delete(id);
    if (isUnknown || !this.isInWhole(id)) {
      // It is out, as was wanted, and in the list only when the server has it there.
      if (isUnknown || !isListed) this.takeOut(id);
      return;
    }
    if (isWanted) this.comesBack = id;
    this.showLibrary(
      ({ not_for_me }) => ({ not_for_me: without(id, not_for_me) }),
      () => {
        if (!this.outByVerdict.has(id)) this.music.putBack(id); // else the verdict's own answer does that
      },
    );
    if (!this.returning.has(id)) {
      this.markNotSaved(id, true);
      this.refused.add(id);
    }
  }

  /** Until it is saved there may be later ones. That one was not saved is told until one is that was made after that. */
  private async saveChoice(of: string | typeof SELECTION, saving: Promise<void>) {
    const choice = this.lastChoice.get(of) ?? 0;
    await saving;
    if (choice > this.choicesTold) this.change({ isChoiceUnsaved: false });
  }

  private choiceRefused() {
    this.choicesTold = this.choices;
    this.change({ isChoiceUnsaved: true });
  }

  /** By Pause, or by the browser. */
  private silence() {
    this.isSilenced = true;
    if (!this.guest) this.staySilent(); // at the end of an audition it is seen whether that was paused
    this.change({ playing: false });
  }

  /** What is refused from now on does not sound again by itself. */
  private staySilent() {
    this.wanted.clear();
    this.comesBack = undefined;
  }

  /** Whatever an audition has said of it, the music may play it. */
  private takeIn(id: string) {
    this.outByVerdict = new Set([...this.outByVerdict].filter((other) => other !== id));
  }

  /** Whether the server has saved it. */
  private async isDone(saving: Promise<void>, otherwise: string): Promise<boolean> {
    try {
      await saving;
      this.saved();
      this.savedVerdict();
      return true;
    } catch (error) {
      console.error(otherwise, error);
      return false;
    }
  }

  /**
   * The server has saved a change of this page. Its library has a revision now that is not known here, so the next news
   * have it read again: also when they tell of the old one, for the Mac app or another page may have taken it back.
   */
  private saved() {
    this.changes++;
    this.changeLibrary(() => ({ revision: '' }));
  }

  /** What the server has, with all that was saved before the answer came. */
  private async read(): Promise<Library> {
    let changes: number;
    let saved: Library;
    do {
      ({ changes } = this);
      saved = await fetchLibrary();
    } while (changes !== this.changes);
    this.reading = undefined; // before anyone is told: who then asks for a read needs a new one
    return saved;
  }

  /** What has not changed stays the very same, so that nobody who shows it is drawn again: a library may be large. */
  private takeOver(saved: Library) {
    const { library: before } = this.state;
    if (!before) return;
    const withUnsaved = <T extends RemovedTrack | Track>(track: T): T => ({
      ...track,
      category: this.own.category.unsaved(track.id) ?? track.category,
      mood: this.own.mood.unsaved(track.id) ?? track.mood,
    });
    const tracks = saved.tracks.map((track) => ({
      ...withUnsaved(track),
      liked: this.own.liked.unsaved(track.id) ?? track.liked,
    }));
    const listed = new Set(saved.not_for_me.map(({ id }) => id));
    for (const id of this.leaving.keys()) this.leaving.set(id, listed.has(id));
    /** It is in the list here alone, since the press. */
    const isAhead = ({ id }: RemovedTrack) =>
      this.leaving.get(id) === false && tracks.some((track) => track.id === id);
    const not_for_me = [...before.not_for_me.filter(isAhead), ...saved.not_for_me.map(withUnsaved)];
    const pulses = Object.fromEntries(
      Object.entries(saved.pulses).map(([mood, pulse]) => [
        mood,
        this.pulses.unsaved(mood) ?? pulse,
      ]),
    );
    for (const track of before.tracks) this.gone.set(track.id, track);
    for (const { id } of tracks) this.gone.delete(id);
    this.outByVerdict = new Set([...this.outByVerdict].filter((id) => this.judging.has(id)));
    this.showLibrary(
      (was) => ({
        categories: listAsBefore(was.categories, saved.categories, ({ name }) => name),
        moods: asBefore(was.moods, saved.moods),
        pulses: asBefore(was.pulses, pulses),
        tracks: listAsBefore(was.tracks, tracks, ({ id }) => id),
        not_for_me: listAsBefore(was.not_for_me, not_for_me, ({ id }) => id),
        revision: saved.revision,
      }),
      () => {
        // The server has taken it after all, and only its answer was lost. An Undo may still wait: then its answer decides.
        for (const id of [...this.refused].filter(
          (id) => listed.has(id) && !this.judging.has(id),
        )) {
          this.markNotSaved(id, false);
          this.refused.delete(id);
          this.music.remove(id);
        }
      },
    );
  }

  private saver<K extends keyof Own>(
    what: K,
    save: (id: string, value: Own[K]) => Promise<void>,
  ): ByTrack<Own[K]> {
    return new ByTrack(
      `The ${what} of a track`,
      async (id, value) => {
        await save(id, value);
        this.saved();
      },
      (id, value) => {
        this.showChanged(id, { [what]: value });
        this.markNotSaved(id, true);
      },
    );
  }

  /** It shows at once, and shows again what the server has when that could not save it. */
  private setOwn<K extends keyof Own>(id: string, what: K, value: Own[K]) {
    const before = this.track(id)?.[what];
    if (before === undefined || before === value) return;
    this.markNotSaved(id, false);
    this.showChanged(id, { [what]: value });
    void this.own[what].save(id, value, before);
  }

  private markNotSaved(id: string, isSo: boolean) {
    this.mark('notSaved', id, isSo);
  }

  private mark(what: 'cannotPlay' | 'notSaved', id: string, isSo: boolean) {
    const marked = this.state[what];
    if (marked.has(id) === isSo) return;
    const now = isSo ? [...marked, id] : [...marked].filter((other) => other !== id);
    this.change({ [what]: new Set(now) });
  }

  private showChanged(id: string, changes: Partial<Track>) {
    const track = this.track(id);
    if (track && !this.inLibrary(id)) this.gone.set(id, { ...track, ...changes });
    const changed = <T extends RemovedTrack | Track>(track: T): T =>
      track.id === id ? { ...track, ...changes } : track;
    this.showLibrary(({ tracks, not_for_me }) => ({
      tracks: tracks.map(changed),
      not_for_me: not_for_me.map(changed),
    }));
  }

  /**
   * The track is neither in the library nor in the list any more. It is not played again, and when it is the current one,
   * the next one is now.
   */
  private takeOut(id: string) {
    this.showLibrary(
      ({ tracks, not_for_me }) => ({
        tracks: without(id, tracks),
        not_for_me: without(id, not_for_me),
      }),
      () => {
        this.music.remove(id);
      },
    );
  }

  private changeLibrary(changes: (library: Library) => Partial<Library>) {
    if (!this.whole) return;
    this.whole = { ...this.whole, ...changes(this.whole) };
    const library = { ...this.whole };
    const { leaving } = this;
    if (leaving.size > 0) library.tracks = library.tracks.filter(({ id }) => !leaving.has(id));
    this.change({ library });
  }

  /**
   * With what the order has to do for it. The sound goes on, unless its track has left, and also when the selection has
   * one more now, or one less.
   */
  private showLibrary(changes: (library: Library) => Partial<Library>, reorder?: () => void) {
    if (!this.whole) return;
    this.go(() => {
      this.changeLibrary(changes);
      reorder?.();
      this.fillOrder();
    });
  }

  private showPulse(mood: string, pulse: PulseStrength) {
    this.changeLibrary(({ pulses }) => ({ pulses: { ...pulses, [mood]: pulse } }));
  }

  private pulseOf({ mood }: Pick<Playable, 'mood'>): PulseStrength {
    return this.state.library?.pulses[mood] ?? USUAL;
  }

  /** Two that fade into each other may be of two moods. One that has just left the library fades out as it was. */
  private setDepths() {
    for (const voice of this.voices) {
      const track = this.track(voice.turn.id);
      if (track) voice.setDepth(DEPTHS[this.pulseOf(track)]);
    }
  }

  private savedVerdict() {
    this.change({ judged: this.state.judged + 1 });
  }

  /** The order chooses from the tracks of the selection. */
  private orderFromLibrary() {
    const { library } = this.state;
    if (!library) return;
    this.music.tracks = chosen(library)
      .map(({ id }) => id)
      .filter((id) => !this.outByVerdict.has(id));
  }

  /** And when none was the current one, as nothing matched until now, there is one again. */
  private fillOrder() {
    this.orderFromLibrary();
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
        this.mark('cannotPlay', id, false);
        return loaded;
      } catch (error) {
        if (!outdated()) {
          console.error(`${this.track(id)?.name ?? id} cannot be played`, error);
          if (error instanceof TrackFault) this.mark('cannotPlay', id, true);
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
    const track = this.track(turn.id);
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

  private track(id: string): Playable | undefined {
    return this.inLibrary(id) ?? this.gone.get(id) ?? this.guest?.track(id);
  }

  private inLibrary(id: string): Track | undefined {
    return this.state.library?.tracks.find((track) => track.id === id);
  }

  /** Also when it is `leaving`. */
  private isInWhole(id: string): boolean {
    return !!this.whole?.tracks.some((track) => track.id === id);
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
        const left = [...cannotPlay].filter((id) => this.inLibrary(id));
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
