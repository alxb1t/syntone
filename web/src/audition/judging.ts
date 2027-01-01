import type { Guest } from '../player/guest';
import { soon } from '../player/soon';
import { Refused, whyNot, whyUnread } from '../session/api';
import type { AuditionNews } from './api';
import {
  type Audition,
  type AuditionTrack,
  cardBefore,
  currentOf,
  type Given,
  goTo,
  judge,
  NOTHING_YET,
  takeBack,
  toNextNew,
  type Verdict,
  without,
  withoutUndo,
  withUndo,
  withTracks,
  withVerdict,
} from './rule';
import { AuditionOrder } from './order';

/** What the page shows. */
export interface JudgingState {
  audition: Audition;
  /** The place at which the current track starts, in seconds from its own start. */
  from: number;
  /** What the newest session made. */
  session: AuditionNews['session'];
  /** The server has answered since the page was opened. */
  isThere: boolean;
  /** Why the last question to the server came to nothing, as a sentence. It is asked again. */
  unread: string | undefined;
  /** Which verdict could not be saved, as a sentence. */
  trouble: string | undefined;
}

interface Server {
  /** `shown` are the tracks that the page has already, by their ids: they come again, whatever their verdict. */
  read: (shown: string[]) => Promise<AuditionNews>;
  /** Only `inPlaceOf` that verdict, if one is named. Gives the one that the track has then. */
  save: (id: string, verdict: Verdict, inPlaceOf?: Verdict) => Promise<Verdict>;
}

/** The player: what the page is at sounds there. */
interface Sound {
  /** Plays the guest in the place of the music. `change` is what a press does to it. */
  audition: (guest: Guest, change: () => void) => void;
  /** For what changes the guest and does not start it. */
  changeAudition: (change: () => void) => void;
  /** The music goes on where it was, without the tracks that were removed. After a pause it does so only `byPress`. */
  endAudition: (removed: readonly string[], byPress: boolean) => void;
  /** One of those that were removed is still there: the server did not take the verdict. */
  putBack: (id: string) => void;
}

/** A verdict to save, or to take back. */
interface Save {
  given: Given;
  /** When it is taken back: those that were given before it, and could be taken back too. */
  before?: readonly Given[];
}

/** The verdict that the track gets. */
const wanted = ({ given, before }: Save) => (before ? given.track.verdict : given.verdict);

/** What saves of one track come to when the last is made alone. */
function asOne(saves: readonly Save[], last: Save): Save {
  if (!last.before) return last;
  const { track } = last.given;
  // A verdict among them comes in place of whatever the track has, and so does then what it is taken back to.
  if (saves.some(({ before }) => !before)) return { given: { track, verdict: track.verdict } };
  return { ...last, given: { track, verdict: (saves[0] ?? last).given.verdict } };
}

const SINCE: Record<Verdict, string> = {
  new: 'made new again',
  liked: 'liked',
  kept: 'kept',
  'not for me': 'marked not for me',
};

/** From a question that came to nothing to the next one, in milliseconds. */
const RETRY = 2000;

/**
 * The audition, as the server has it and as the presses change it. A verdict is on screen before it is saved. It stands
 * above the places: what can be taken back, and what is still to be saved, stays when the page is left.
 */
export class Judging {
  private state: JudgingState = {
    audition: NOTHING_YET,
    from: 0,
    session: null,
    isThere: false,
    unread: undefined,
    trouble: undefined,
  };
  private readonly listeners = new Set<() => void>();
  private isOpen = false;
  private isReading = false;
  /** Counts what makes an answer old that was asked for before: a save, for one, or that the page was left. */
  private changes = 0;
  /** The verdicts that the server has, as far as is known. */
  private readonly saved = new Map<string, Verdict>();
  /** Those it is still to get, in the order of the presses: the first is on its way. */
  private readonly saves: Save[] = [];
  /** The track whose verdict could not be saved last. Undefined after one that was deleted: the next press settles that. */
  private troubled: string | undefined;
  /** Those that could not be saved. One may still be waiting to be taken back. */
  private readonly notSaved = new WeakSet<Given>();
  private readonly order: AuditionOrder;

  constructor(
    private readonly server: Server,
    /** A verdict on this track was pressed, or taken back. */
    private readonly onPressed: (id: string) => void,
    /** The server has saved a verdict, or may have. */
    private readonly onSaved: () => void,
    private readonly sound: Sound,
  ) {
    this.order = new AuditionOrder({
      audition: () => this.state.audition,
      goneTo: (id) => {
        this.change({
          audition: goTo(this.state.audition, id),
          from: this.order.current?.from ?? 0,
        });
      },
      toNextNew: this.toNextNew,
      toCardBefore: this.toCardBefore,
      seek: this.seek,
    });
  }

  readonly getState = () => this.state;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The page is shown. */
  readonly open = () => {
    this.isOpen = true;
    this.readAgain();
  };

  /** The page is left. */
  readonly close = () => {
    this.end();
    this.isOpen = false;
    this.changes++;
    this.troubled = undefined;
    const audition = { ...NOTHING_YET, given: this.state.audition.given };
    this.change({ audition, isThere: false, unread: undefined, trouble: undefined });
    this.order.begin();
  };

  /** For whoever knows that there may be other tracks, or other verdicts. */
  readonly readAgain = () => {
    this.changes++;
    if (!this.isReading) void this.read(); // else that read goes on until it has this too
  };

  /** The current track sounds. Until the first press of the audition it does not. */
  readonly hear = () => {
    if (this.state.audition.current) this.sound.audition(this.order, () => undefined);
  };

  /** The current track goes on from this place, in seconds. */
  readonly seek = (from: number) => {
    const { audition } = this.state;
    if (!audition.current) return;
    this.sound.changeAudition(() => {
      this.change({ audition });
      this.begin(from);
    });
  };

  /** This verdict on the current track, and on to the next new one. */
  readonly judge = (verdict: Verdict) => {
    if (!currentOf(this.state.audition)) return;
    const audition = judge(this.state.audition, verdict);
    this.press(audition);
    const given = audition.given.at(-1);
    if (given) this.save({ given });
  };

  /** Takes back the last verdict of this audition, and goes to its track. */
  readonly takeBack = () => {
    const given = this.state.audition.given.at(-1);
    if (!given) return;
    this.changes++; // an answer that is on its way may be one without this track
    const audition = takeBack(this.state.audition);
    this.press(audition);
    this.save({ given, before: audition.given });
  };

  /**
   * The browser leaves the app, and what waits here would go with it. One save for each track is enough, and those of
   * different tracks need no order. One whose track has another on its way might overtake that: then it is as if it
   * had not been sent. Only these wait on, should the browser come back to the page or let it run a little longer: one
   * that was replaced may not come after the last.
   */
  readonly sendWaiting = () => {
    const waiting = this.saves.splice(1);
    for (const save of waiting) {
      const same = waiting.filter(({ given }) => given.track.id === save.given.track.id);
      if (save === same.at(-1)) this.saves.push(asOne(same, save));
    }
    for (const save of this.saves.slice(1)) {
      this.ask(save).catch(() => undefined); // nobody is there to be told
    }
  };

  readonly toNextNew = () => {
    const audition = toNextNew(this.state.audition);
    if (audition.current === this.state.audition.current) this.hear();
    else this.press(audition);
  };

  readonly toCardBefore = () => {
    const before = cardBefore(this.state.audition);
    if (before) this.goTo(before);
  };

  readonly goTo = (id: string) => {
    this.press(goTo(this.state.audition, id));
  };

  /**
   * After a press, which has made this of the audition that was on screen: the track that is current now sounds. When no
   * track is new any more, the audition is over.
   */
  private press(audition: Audition) {
    if (audition.current) {
      this.sound.audition(this.order, () => {
        this.change({ audition });
        this.begin();
      });
    } else {
      this.change({ audition });
      this.end(true);
    }
  }

  private begin(from?: number) {
    this.order.begin(from);
    this.change({ from: this.order.current?.from ?? 0 });
  }

  private end(byPress = false) {
    const { tracks } = this.state.audition;
    const removed = tracks.filter(({ verdict }) => verdict === 'not for me');
    this.sound.endAudition(
      removed.map(({ id }) => id),
      byPress,
    );
  }

  private async read() {
    this.isReading = true;
    while (this.isOpen) {
      const { changes } = this;
      try {
        const news = await this.server.read(this.state.audition.tracks.map(({ id }) => id));
        if (changes !== this.changes) continue;
        this.takeOver(news);
        break;
      } catch (error) {
        if (changes !== this.changes) continue;
        console.error('The audition cannot be read', error);
        this.change({ unread: whyUnread(error) });
        await soon(RETRY);
      }
    }
    this.isReading = false;
  }

  private takeOver({ tracks, session }: AuditionNews) {
    for (const { id, verdict } of tracks) this.saved.set(id, verdict);
    const shown = tracks.map((track) => ({ ...track, verdict: this.verdictOf(track.id) }));
    this.update(() => ({
      audition: withTracks(this.state.audition, shown),
      session,
      isThere: true,
      unread: undefined,
    }));
  }

  /** Not by a press: what sounds goes on, unless its track is there no more. */
  private update(changes: () => Partial<JudgingState>) {
    this.sound.changeAudition(() => {
      this.change(changes());
      if (this.state.audition.current !== this.order.current?.id) this.begin();
    });
    if (!this.state.audition.current) this.end();
  }

  /** The one to show: the last that was given here and waits, or what the server has. */
  private verdictOf(id: string): Verdict {
    const waiting = this.saves.findLast(({ given }) => given.track.id === id);
    return waiting ? wanted(waiting) : (this.saved.get(id) ?? 'new');
  }

  /** After a press. */
  private save(save: Save) {
    if (!this.troubled) this.change({ trouble: undefined });
    this.onPressed(save.given.track.id);
    this.saves.push(save);
    if (this.saves.length === 1) void this.send();
  }

  /** One after another, so that a verdict and its undo end as they were pressed. */
  private async send() {
    for (let save = this.saves[0]; save; save = this.saves[0]) {
      const { id } = save.given.track;
      try {
        const stands = await this.ask(save);
        this.saves.shift();
        this.saved.set(id, stands);
        if (stands !== wanted(save)) this.keptSince(save.given, stands);
        else if (this.troubled === id) this.change({ trouble: undefined });
      } catch (error) {
        console.error('The verdict was not saved', error);
        this.saves.shift();
        this.refused(save, error);
      }
      this.onSaved();
      this.readAgain();
    }
  }

  private ask(save: Save): Promise<Verdict> {
    const { given, before } = save;
    return this.server.save(given.track.id, wanted(save), before && given.verdict);
  }

  /** The verdict was not taken back, for the track has another one, which stays. */
  private keptSince(given: Given, stands: Verdict) {
    const { id, name } = given.track;
    this.update(() => ({
      audition: withVerdict(this.state.audition, id, this.verdictOf(id)),
    }));
    if (this.notSaved.has(given)) return; // it never had the one to take back, and that was said
    this.troubled = undefined;
    this.change({
      trouble: `${name} was ${SINCE[stands]} since, so nothing was taken back. That Undo is used up.`,
    });
  }

  private refused({ given, before }: Save, wrong: unknown) {
    const { track } = given;
    if (wrong instanceof Refused && wrong.status === 404) {
      this.deleted(track);
      return;
    }
    if (!before) this.notSaved.add(given);
    this.troubled = track.id;
    const trouble = `The verdict on ${track.name} was not saved. ${whyNot(wrong)}`;
    this.update(() => {
      let audition = withVerdict(this.state.audition, track.id, this.verdictOf(track.id));
      if (!before) audition = withoutUndo(audition, given);
      // It is still to be taken back, unless the verdict itself was not saved either.
      else if (this.saved.get(track.id) !== track.verdict) {
        audition = withUndo(audition, given, before);
      }
      return { audition, trouble };
    });
    if (this.verdictOf(track.id) !== 'not for me') this.sound.putBack(track.id);
  }

  /** The track is there no more, so nothing can be said of it, or be taken back. */
  private deleted({ id, name }: AuditionTrack) {
    this.troubled = undefined;
    this.update(() => ({
      audition: without(this.state.audition, id),
      trouble: `${name} was deleted.`,
    }));
  }

  private change(changes: Partial<JudgingState>) {
    this.state = { ...this.state, ...changes };
    for (const listener of this.listeners) listener();
  }
}
