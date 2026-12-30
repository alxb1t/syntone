# The pulse

A playing track gets louder and softer about 16 times a second, and is at its full level on every beat. Both apps pulse by
this rule. `pulse.test-vector.json` beside this page holds numbers to check an implementation with.

All times are in seconds from the start of the track's audio. `beats` are the ones of the track in `syntone.db`
([library.md](library.md)): rising, uneven, sometimes none. Nothing else of the track is used, neither its tempo nor its
`first_beat`.

## The gain

Every sample of the track, in all its channels, is multiplied by

```
gain  = 1 − depth × (1 − cos(2π × turns)) / 2
```

`turns` counts the pulses. Where it is a whole number the gain is 1, and halfway between two of them it is `1 − depth`.

| strength | depth |
|---|---|
| Off | 0 |
| Low | 0.30 |
| Medium | 0.50 |
| High | 0.75 |

## The turns

| where `time` is | turns |
|---|---|
| from a beat `a` to the next one, `b` | `n × (time − a) / (b − a)`, with `n = max(1, round(16 × (b − a)))` |
| before the first beat | `16 × (time − first)`, which is below 0 |
| from the last beat on | `16 × (time − last)` |
| in a track with no beat | `16 × time` |

- `round` goes to the nearest whole number, and a half goes up: 2.5 is 3.
- Between two beats there is a whole number of pulses, spread evenly. So `turns` is whole on every beat, and the gain never
  jumps. A hole with no beat in it is one long gap.
- Before the first beat and after the last there is no beat on the other side to arrive at, so the pulse runs there at
  exactly 16 a second, counted from the beat that is there.
- This keeps the pulse between 12 and 20 a second wherever two beats are at least 0.1 s apart. The closest ones found in a
  real track so far are 0.17 s apart.

## A change of strength

Each track pulses as strong as its mood: `docs/library.md`, `moods`. That strength changes when somebody sets another one
for the mood, in either app, and when the track gets another mood.

When the strength changes while a track plays, the depth goes to its new value with a time constant of 20 ms. So nothing
clicks, and the pulse stays on the beats:

```
depth(t) = new + (old − new) × e^(−t / 0.02)          t: seconds since the change
```

Sample by sample that is `depth += (new − depth) × (1 − e^(−1 / (0.02 × sample rate)))`. A change during a change starts from
the depth of that moment. A track starts at the depth of the strength that is set then, with no such way to it, also when
the strength changed while the track was waiting for its turn.

## Two tracks at once

During a crossfade each of the two tracks has its own gain, by its own beats and its own time. They are pulsed first and
mixed after. Each has the strength of its own mood, and a change goes to all
that sound, also to the one that fades out.

The time is the time in the audio of the sample that is being played, never a clock beside it: it stands still while the
player is paused.

## The test numbers

`pulse.test-vector.json` holds

- `strengths`: the depth of each;
- `cases`: the `beats` of a made-up track; `pulses`, the `n` of each gap between them; and `points`, the `gain` in each
  strength at a `time`;
- `changes`: `points` with the `depth` so many seconds `after` a change of strength.

An implementation gives each gain and each depth to within 0.000001.
