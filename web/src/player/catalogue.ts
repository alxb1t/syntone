import type { PulseStrength } from '../parts';
import { isNotThere } from '../session/api';
import { ByTrack } from './by-track';
import type { Playable } from './guest';
import { InTurn } from './in-turn';
import {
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
} from './library';
import { OneByOne } from './one-by-one';
import { asBefore, listAsBefore, marked } from './same';
import { chosen, isSame, type Selection, thatExists } from './selection';
import { soon } from './soon';

/** What the pages show of the library, and of what was changed in it. */
export interface CatalogueState {
  /** Undefined until the server has answered. */
  library: Library | undefined;
  /** The server did not answer, or not with the library. It is asked again. */
  isAway: boolean;
  /** The tracks of which the last change could not be saved, the first one first. They show what the server has. */
  notSaved: ReadonlySet<string>;
  /** The last selection, or the last pulse of a mood, could not be saved. */
  isChoiceUnsaved: boolean;
  /** Counts the verdicts given here that the server has saved, and the tracks it has deleted, for whoever shows them too. */
  judged: number;
}

/** What becomes of turns in the order of the music when other tracks are shown. */
interface Moved {
  /** These are not played again. */
  out?: readonly string[];
  /** This one was to go out, and is where it was. */
  back?: string;
}

/** What the catalogue tells whoever plays from it, and asks there. */
interface Listener {
  /** This is shown now in the place of what was. */
  tell: (changes: Partial<CatalogueState>) => void;
  /**
   * `change` tells of tracks that are others now, and after it there may be others `toPlay`. The sound goes on, unless its
   * track is out, and also when the selection has one more now, or one less.
   */
  rearrange: (change: () => void, moved: Moved) => void;
  /** A press has said that this one is not for me, and that is to be saved. */
  leaves: (id: string) => void;
  /** That has its answer. `isBack`: the server did not take it, and the track is about to come back. */
  hasLeft: (id: string, isBack: boolean) => void;
  /** One of an audition, which the library may not have. It can be changed all the same. */
  guestTrack: (id: string) => Playable | undefined;
}

/** What is changed of a track with one press. It shows before it is saved. */
type Own = Pick<Track, 'liked' | 'category' | 'mood'>;

/** From a failure to load the library to the next try, in milliseconds. It doubles each time, up to the longest. */
const RETRY = 1000;
const LONGEST_RETRY = 30_000;

/** The one choice that is not of a mood. */
const SELECTION = Symbol('the selection');

const without = <T extends { id: string }>(id: string, tracks: T[]) =>
  tracks.filter((track) => track.id !== id);

/**
 * The library as this page has it: what was read, and over that what was changed here, also while it is not saved yet.
 * All that changes the library goes through this. Of the sound it knows nothing.
 */
export class Catalogue {
  private shown: CatalogueState = {
    library: undefined,
    isAway: false,
    notSaved: new Set(),
    isChoiceUnsaved: false,
    judged: 0,
  };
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

  constructor(private readonly listener: Listener) {}

  get state(): CatalogueState {
    return this.shown;
  }

  /** The tracks of the selection, by their ids, without those that an audition has said are not for me. */
  get toPlay(): string[] {
    const { library } = this.shown;
    return library
      ? chosen(library)
          .map(({ id }) => id)
          .filter((id) => !this.outByVerdict.has(id))
      : [];
  }

  /** Also one that is `gone`, or that only an audition has. */
  track(id: string): Playable | undefined {
    return this.inLibrary(id) ?? this.gone.get(id) ?? this.listener.guestTrack(id);
  }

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

  /** What the music chooses from now on. The same one is saved again only when it was refused. */
  select(selection: Selection) {
    if (!this.whole) return;
    if (!isSame(selection, this.whole.selection)) this.changeLibrary(() => ({ selection }));
    else if (!this.selections.isRefused) return;
    this.lastChoice.set(SELECTION, ++this.choices);
    void this.selections.save(selection);
  }

  /** For every track of the mood. `before` is the one that it had. */
  setPulse(mood: string, pulse: PulseStrength, before: PulseStrength) {
    this.showPulse(mood, pulse);
    this.lastChoice.set(mood, ++this.choices);
    void this.pulses.save(mood, pulse, before);
  }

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

  /** All that could not be saved until now was seen. */
  notSavedSeen() {
    this.change({ notSaved: new Set(), isChoiceUnsaved: false });
  }

  /**
   * The track leaves the library for the list of those that are not for me, before that is saved. When it cannot be, the
   * track is back where it was: docs/design/spec.md, section 2.
   */
  readonly notForMe = async (id: string) => {
    const track = this.track(id);
    const { whole } = this;
    if (!track || !whole || this.leaving.has(id)) return;
    this.listener.leaves(id);
    this.markNotSaved(id, false);
    this.refused.delete(id);
    const isListed = whole.not_for_me.some((other) => other.id === id);
    this.leaving.set(id, isListed);
    const { name, category, mood } = track;
    // Until the library is read again the time is the one of this page.
    const removed = { id, name, category, mood, removed_at: new Date().toISOString() };
    this.showLibrary(({ not_for_me }) => ({ not_for_me: [removed, ...without(id, not_for_me)] }), {
      out: [id],
    });
    await this.moves.do(id, async () => {
      try {
        await saveNotForMe(id);
        this.leaving.delete(id);
        this.listener.hasLeft(id, false);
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

  /** All that the audition has said are not for me. False when there are none, and were none before. */
  takeVerdicts(removed: readonly string[]): boolean {
    const were = this.outByVerdict;
    this.outByVerdict = new Set(removed);
    return removed.length > 0 || were.size > 0;
  }

  /**
   * The server did not take it that this one was removed: the music may play it again, if the library here has it, and
   * it is not being removed by another press.
   */
  readonly putBack = (id: string) => {
    this.takeIn(id);
    if (!this.inLibrary(id)) return;
    this.refused.add(id);
    this.showLibrary(() => ({}), { back: id });
  };

  /** The server did not save that this track is not for me, and may not know it any more. */
  private notRemoved(id: string, isUnknown: boolean) {
    const isListed = this.leaving.get(id);
    this.leaving.delete(id);
    const isBack = !isUnknown && !!this.whole?.tracks.some((track) => track.id === id);
    this.listener.hasLeft(id, isBack);
    if (!isBack) {
      // It is out, as was wanted, and in the list only when the server has it there.
      if (isUnknown || !isListed) this.takeOut(id);
      return;
    }
    this.showLibrary(
      ({ not_for_me }) => ({ not_for_me: without(id, not_for_me) }),
      this.outByVerdict.has(id) ? {} : { back: id }, // the verdict's own answer does that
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

  private savedVerdict() {
    this.change({ judged: this.shown.judged + 1 });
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
    const { library: before } = this.shown;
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
    // The server has taken it after all, and only its answer was lost. An Undo may still wait: then its answer decides.
    const out = [...this.refused].filter((id) => listed.has(id) && !this.judging.has(id));
    for (const id of out) this.refused.delete(id);
    this.showLibrary(
      (was) => ({
        categories: listAsBefore(was.categories, saved.categories, ({ name }) => name),
        moods: asBefore(was.moods, saved.moods),
        pulses: asBefore(was.pulses, pulses),
        tracks: listAsBefore(was.tracks, tracks, ({ id }) => id),
        not_for_me: listAsBefore(was.not_for_me, not_for_me, ({ id }) => id),
        revision: saved.revision,
      }),
      { out },
    );
    for (const id of out) this.markNotSaved(id, false);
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
    const { notSaved: before } = this.shown;
    const notSaved = marked(before, id, isSo);
    if (notSaved !== before) this.change({ notSaved });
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
      { out: [id] },
    );
  }

  private showPulse(mood: string, pulse: PulseStrength) {
    this.changeLibrary(({ pulses }) => ({ pulses: { ...pulses, [mood]: pulse } }));
  }

  private showLibrary(changes: (library: Library) => Partial<Library>, moved: Moved = {}) {
    if (!this.whole) return;
    this.listener.rearrange(() => {
      this.changeLibrary(changes);
    }, moved);
  }

  private changeLibrary(changes: (library: Library) => Partial<Library>) {
    if (!this.whole) return;
    this.whole = { ...this.whole, ...changes(this.whole) };
    const library = { ...this.whole };
    const { leaving } = this;
    if (leaving.size > 0) library.tracks = library.tracks.filter(({ id }) => !leaving.has(id));
    this.change({ library });
  }

  private change(changes: Partial<CatalogueState>) {
    this.shown = { ...this.shown, ...changes };
    this.listener.tell(changes);
  }

  private inLibrary(id: string): Track | undefined {
    return this.shown.library?.tracks.find((track) => track.id === id);
  }
}
