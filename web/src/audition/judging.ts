import { soon } from '../player/soon';
import { whyNot } from '../session/api';
import type { AuditionNews } from './api';
import {
  type Audition,
  type AuditionTrack,
  currentOf,
  goTo,
  judge,
  NOTHING_YET,
  takeBack,
  toNextNew,
  type Verdict,
  withoutUndo,
  withTracks,
  withVerdict,
} from './audition';

/** What the page shows. */
export interface JudgingState {
  audition: Audition;
  /** What the newest session made. */
  session: AuditionNews['session'];
  /** The server has answered since the page was opened. */
  isThere: boolean;
  /** It did not answer the last question. It is asked again. */
  isAway: boolean;
  /** Which verdict could not be saved, as a sentence. */
  trouble: string | undefined;
}

interface Server {
  /** `shown` are the tracks that the page has already, by their ids: they come again, whatever their verdict. */
  read: (shown: string[]) => Promise<AuditionNews>;
  save: (id: string, verdict: Verdict) => Promise<void>;
}

interface Save {
  track: AuditionTrack;
  verdict: Verdict;
  /** It takes a verdict back. */
  isUndo: boolean;
}

/** From a question that the server did not answer to the next one, in milliseconds. */
const RETRY = 2000;

/**
 * The audition, as the server has it and as the presses change it. A verdict is on screen before it is saved. It stands
 * above the places: what can be taken back, and what is still to be saved, stays when the page is left.
 */
export class Judging {
  private state: JudgingState = {
    audition: NOTHING_YET,
    session: null,
    isThere: false,
    isAway: false,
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
  /** The track whose verdict could not be saved last. */
  private troubled: string | undefined;

  constructor(
    private readonly server: Server,
    /** The server has saved a verdict. */
    private readonly onSaved: () => void,
  ) {}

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
    this.isOpen = false;
    this.changes++;
    this.troubled = undefined;
    const audition = { ...NOTHING_YET, given: this.state.audition.given };
    this.change({ audition, isThere: false, isAway: false, trouble: undefined });
  };

  /** For whoever knows that there may be other tracks, or other verdicts. */
  readonly readAgain = () => {
    this.changes++;
    if (!this.isReading) void this.read(); // else that read goes on until it has this too
  };

  /** This verdict on the current track, and on to the next new one. */
  readonly judge = (verdict: Verdict) => {
    const track = currentOf(this.state.audition);
    if (!track) return;
    this.change({ audition: judge(this.state.audition, verdict) });
    this.save({ track, verdict, isUndo: false });
  };

  /** Takes back the last verdict of this audition, and goes to its track. */
  readonly takeBack = () => {
    const track = this.state.audition.given.at(-1);
    if (!track) return;
    this.change({ audition: takeBack(this.state.audition) });
    this.save({ track, verdict: track.verdict, isUndo: true });
  };

  readonly toNextNew = () => {
    this.change({ audition: toNextNew(this.state.audition) });
  };

  readonly goTo = (id: string) => {
    this.change({ audition: goTo(this.state.audition, id) });
  };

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
        this.change({ isAway: true });
        await soon(RETRY);
      }
    }
    this.isReading = false;
  }

  private takeOver({ tracks, session }: AuditionNews) {
    for (const { id, verdict } of tracks) this.saved.set(id, verdict);
    const shown = tracks.map((track) => ({ ...track, verdict: this.verdictOf(track.id) }));
    this.change({
      audition: withTracks(this.state.audition, shown),
      session,
      isThere: true,
      isAway: false,
    });
  }

  /** The one to show: the last that was given here and waits, or what the server has. */
  private verdictOf(id: string): Verdict {
    const waiting = this.saves.findLast(({ track }) => track.id === id);
    return waiting?.verdict ?? this.saved.get(id) ?? 'new';
  }

  private save(save: Save) {
    this.saves.push(save);
    if (this.saves.length === 1) void this.send();
  }

  /** One after another, so that a verdict and its undo end as they were pressed. */
  private async send() {
    for (let save = this.saves[0]; save; save = this.saves[0]) {
      const { track, verdict } = save;
      try {
        await this.server.save(track.id, verdict);
        this.saves.shift();
        this.saved.set(track.id, verdict);
        if (this.troubled === track.id) this.change({ trouble: undefined });
        this.onSaved();
      } catch (error) {
        console.error('The verdict was not saved', error);
        this.saves.shift();
        this.refused(save, error);
      }
      this.readAgain();
    }
  }

  private refused({ track, isUndo }: Save, wrong: unknown) {
    let audition = withVerdict(this.state.audition, track.id, this.verdictOf(track.id));
    if (!isUndo) audition = withoutUndo(audition, track);
    // It is still to be taken back, unless the verdict itself was not saved either.
    else if (this.saved.get(track.id) !== track.verdict) {
      audition = { ...audition, given: [...audition.given, track] };
    }
    this.troubled = track.id;
    this.change({
      audition,
      trouble: `The verdict on ${track.name} was not saved. ${whyNot(wrong)}`,
    });
  }

  private change(changes: Partial<JudgingState>) {
    this.state = { ...this.state, ...changes };
    for (const listener of this.listeners) listener();
  }
}
