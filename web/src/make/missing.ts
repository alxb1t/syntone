import type { Preset, Session, SessionTrack } from '../session/api';
import type { Choice } from './choice';
import { MOST_TRACKS } from './numbers';

/** What a session did not make, chosen as it was asked for, with the amounts that were confirmed for it. The server knows
 * it, also after it was started again. */
export function missingFrom({ tracks, limit, highest_price }: Session, presets: Preset[]) {
  const groups = new Map<string, { asked: Omit<Preset, 'name'>; preset?: Preset; count: number }>();
  for (const track of tracks) {
    if (track.state === 'made') continue;
    const { prompt, category, mood, tempo, length } = track;
    const preset = presets.find((one) => isOf(track, one));
    const key = JSON.stringify([preset?.name, prompt, category, mood, tempo, length]);
    const group = groups.get(key);
    if (group) group.count++;
    else {
      groups.set(key, { asked: { prompt, category, mood, tempo, length }, preset, count: 1 });
    }
  }

  const counts = new Map<string, number>();
  const edits = new Map<string, string>();
  const own: Choice['own'] = [];
  for (const { asked, preset, count } of groups.values()) {
    let left = count;
    if (preset && !counts.has(preset.name)) {
      counts.set(preset.name, Math.min(left, MOST_TRACKS));
      if (asked.prompt !== preset.prompt) edits.set(preset.name, asked.prompt);
      left -= MOST_TRACKS;
    }
    for (; left > 0; left -= MOST_TRACKS) {
      own.push({ id: own.length + 1, count: Math.min(left, MOST_TRACKS), ...asked });
    }
  }
  return { counts, edits, own, limit: limit.toFixed(2), highestPrice: highest_price.toFixed(2) };
}

/** Whether ticking this preset asks for such a track, with its prompt edited at most. */
function isOf(track: SessionTrack, preset: Preset): boolean {
  return (
    track.preset === preset.name &&
    track.category === preset.category &&
    track.mood === preset.mood &&
    track.tempo === preset.tempo &&
    track.length === preset.length
  );
}
