import type { Guest } from '../player/guest';
import { soon } from '../player/soon';
import { isNotThere, Refused, whyNot, whyUnread } from '../session/api';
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
  withoutUndos,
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
  /** Only `inPlaceOf` one of those verdicts, if some are named. Gives the one that the track has then. */
  save: (id: string, verdict: Verdict, inPlaceOf?: readonly Verdict[]) => Promise<Verdict>;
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

/** A track that was judged here. */
interface Judged {
  name: string;
  /** What the last press made of it: a verdict, or the one that an Undo goes back to. */
  wanted: Verdict;
  /** Those of its verdicts that could be taken back when it was saved last. After a save that fails they can be again. */
  undos: readonly Given[];
  /** All that it may have on the server by what was sent from here, unless it was refused. Any other was given elsewhere. */
  ours: Verdict[];
  isSaving: boolean;
  /** The last of its verdicts that stood when it was sent last. */
  sent: Given | undefined;
  /** What was sent as the browser left, beside a save that was on its way. Gives the verdicts that stood, if it was done. */
  beside: Promise<readonly Given[] | undefined>[];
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
  /** Each track that was judged here, by its id. */
  private readonly judged = new Map<string, Judged>();
  /** Every verdict that was given here, in the order of the presses. */
  private readonly everGiven: Given[] = [];
  /** The track whose verdict could not be saved last. Undefined after one that was deleted: the next press settles that. */
  private troubled: string | undefined;
  private readonly order: AuditionOrder;

  constructor(
    private readonly server: Server,
    /** A verdict on this track was pressed, or taken back. */
    private readonly onPressed: (id: string) => void,
    /** The server has saved a verdict on this track, or may have. Unless it was the last, another one waits for that. */
    private readonly onSaved: (id: string, isLast: boolean) => void,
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
    const track = currentOf(this.state.audition);
    if (!track) return;
    const judged = this.judged.get(track.id);
    // Undo goes back to the one that was given elsewhere then, and not past it.
    if (judged && !judged.isSaving && !judged.ours.includes(track.verdict)) this.forget(track.id);
    const audition = judge(this.state.audition, verdict);
    this.press(audition);
    const given = audition.given.at(-1);
    if (!given) return;
    this.everGiven.push(given);
    this.save(track, verdict);
  };

  /** Takes back the last verdict of this audition, and goes to its track. */
  readonly takeBack = () => {
    const track = this.state.audition.given.at(-1)?.track;
    if (!track) return;
    this.changes++; // an answer that is on its way may be one without this track
    this.press(takeBack(this.state.audition));
    this.save(track, track.verdict);
  };

  /**
   * The browser leaves the app, and a press that waits for the save before it would go with it. Sent now, it might
   * overtake that one: then it is as if it had not been sent. Should the browser come back to the page, it is sent once
   * more when both have ended.
   */
  readonly sendWaiting = () => {
    for (const [id, judged] of this.judged) {
      const given = this.givenTo(id);
      if (!judged.isSaving || judged.sent === given.at(-1)) continue;
      const { wanted } = judged;
      const done = this.send(id, judged).then(
        (stands) => (stands === wanted ? given : undefined),
        () => undefined, // nobody is there to be told
      );
      judged.beside.push(done);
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
    const isShown = (id: string) => tracks.some((track) => track.id === id);
    // The page may have been left since the press.
    const unsaved = [...this.judged].flatMap(([id, { isSaving, wanted }]) =>
      isSaving && !isShown(id) ? { id, verdict: wanted } : [],
    );
    const removed = [...tracks, ...unsaved].filter(({ verdict }) => verdict === 'not for me');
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

  /** The one to show: what was pressed here and is not saved yet, or what the server has. */
  private verdictOf(id: string): Verdict {
    const judged = this.judged.get(id);
    return judged?.isSaving ? judged.wanted : (this.saved.get(id) ?? 'new');
  }

  /** What can be taken back of this track. */
  private givenTo(id: string): Given[] {
    return this.state.audition.given.filter(({ track }) => track.id === id);
  }

  /** After a press. */
  private save({ id, name }: AuditionTrack, wanted: Verdict) {
    if (!this.troubled) this.change({ trouble: undefined });
    this.onPressed(id);
    const judged = this.judged.get(id) ?? {
      name,
      wanted,
      undos: [],
      ours: [],
      isSaving: false,
      sent: undefined,
      beside: [],
    };
    Object.assign(judged, { name, wanted });
    this.judged.set(id, judged);
    if (!judged.isSaving) void this.saveNow(id, judged); // else it goes on until it has this too
  }

  /** Saves the track, and then again until the server has what was pressed last, or cannot take it. */
  private async saveNow(id: string, judged: Judged) {
    judged.isSaving = true;
    const given = this.givenTo(id);
    const { wanted } = judged;
    const answer = await this.send(id, judged).then(
      (stands) => ({ stands }),
      (wrong: unknown) => ({ wrong }),
    );
    const done: (readonly Given[] | undefined)[] = [
      'stands' in answer && answer.stands === wanted ? given : undefined,
    ];
    while (judged.beside.length) done.push(...(await Promise.all(judged.beside.splice(0))));
    const isAlone = done.length === 1; // else nobody knows which came last
    if (done.some(Boolean)) judged.undos = done.flatMap((one) => one ?? []);
    const isGone = 'wrong' in answer && isNotThere(answer.wrong);
    const isLast = isGone || (isAlone && this.givenTo(id).at(-1) === given.at(-1));
    const waiting = this.givenTo(id).filter((one) => !given.includes(one));
    judged.isSaving = !isLast;

    if ('stands' in answer) {
      const { stands } = answer;
      this.saved.set(id, stands);
      if (stands === wanted && isAlone) judged.ours = [wanted];
      // An Undo that waits is told so by its own answer.
      if (stands !== wanted && !judged.ours.includes(stands) && (isLast || waiting.length))
        this.keptSince(id, judged, stands, waiting);
      else if (isLast) this.isSaved(id);
    } else {
      console.error('The verdict was not saved', answer.wrong);
      if (isGone) this.deleted(id, judged);
      else {
        if (isLast) this.refused(id, judged, answer.wrong);
        if (wanted === 'not for me' && this.verdictOf(id) !== wanted) this.sound.putBack(id);
      }
    }
    this.onSaved(id, isLast);
    this.readAgain();
    if (!isLast) void this.saveNow(id, judged);
  }

  /** What was pressed last. When that only takes back, it comes in place of nothing but what was said here. */
  private async send(id: string, judged: Judged): Promise<Verdict> {
    const given = this.givenTo(id);
    const { wanted } = judged;
    const isUndo = given.every((one) => judged.undos.includes(one));
    const inPlaceOf = isUndo ? [...new Set(judged.ours)] : undefined;
    judged.ours.push(wanted);
    judged.sent = given.at(-1);
    try {
      return await this.server.save(id, wanted, inPlaceOf);
    } catch (wrong) {
      // It never came there. Without an answer it may have.
      if (wrong instanceof Refused) judged.ours.splice(judged.ours.lastIndexOf(wanted), 1);
      throw wrong;
    }
  }

  private isSaved(id: string) {
    if (this.troubled !== id) return;
    this.troubled = undefined;
    this.change({ trouble: undefined });
  }

  /**
   * The verdict was not taken back, for the track has another one, which stays. Those that are `waiting` were pressed since
   * and come in its place: Undo goes back to it then, and not past it.
   */
  private keptSince(id: string, judged: Judged, stands: Verdict, waiting: readonly Given[]) {
    this.troubled = undefined;
    const trouble = `${judged.name} was ${SINCE[stands]} since, so nothing was taken back. That Undo is used up.`;
    const [first] = waiting;
    if (!first) {
      this.forget(id);
      this.update(() => ({ audition: withVerdict(this.state.audition, id, stands), trouble }));
      return;
    }
    first.track = { ...first.track, verdict: stands };
    judged.undos = judged.undos.filter((one) => waiting.includes(one));
    judged.ours = [];
    const { audition } = this.state;
    const given = audition.given.filter((one) => one.track.id !== id || waiting.includes(one));
    this.change({ audition: { ...audition, given }, trouble });
  }

  /** All is as it was when the track was saved last: what was taken back since can be taken back again. */
  private refused(id: string, judged: Judged, wrong: unknown) {
    this.troubled = id;
    this.update(() => {
      const audition = withVerdict(this.state.audition, id, this.verdictOf(id));
      const given = this.everGiven.filter((one) =>
        (one.track.id === id ? judged.undos : audition.given).includes(one),
      );
      const trouble = `The verdict on ${judged.name} was not saved. ${whyNot(wrong)}`;
      return { audition: { ...audition, given }, trouble };
    });
  }

  /** The track is there no more, so nothing can be said of it, or be taken back. */
  private deleted(id: string, judged: Judged) {
    this.troubled = undefined;
    this.forget(id);
    this.update(() => ({
      audition: without(this.state.audition, id),
      trouble: `${judged.name} was deleted.`,
    }));
  }

  /** None of its verdicts can be taken back any more. */
  private forget(id: string) {
    this.judged.delete(id);
    this.change({ audition: withoutUndos(this.state.audition, id) });
  }

  private change(changes: Partial<JudgingState>) {
    this.state = { ...this.state, ...changes };
    for (const listener of this.listeners) listener();
  }
}
