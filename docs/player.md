# The player

Which track plays after which, what a selection holds, and how long a sitting is: both apps do it by these rules. Three
files beside this page hold numbers to check an implementation with: `order.test-vector.json`,
`selection.test-vector.json` and `sitting.test-vector.json`. The pulse has a page of its own, [pulse.md](pulse.md).

What is seen and said of it is in [the design](design/spec.md): sections 2 and 4.1.

## The order

One playing of a track is a *turn*. A track that plays again has another turn. The turns stand in a row: those that
were, the current one, and those ahead that are known already. A new one is only ever chosen at the end of the row.

**Choosing.** One of the tracks of the selection, by chance, each as likely as the other. It is none of those that
cannot be played; without another there is no turn. Of the rest these fall out, in this order, unless none would be
left:

1. the track of the last turn in the row;
2. those that have played in this round.

**The round.** It holds the tracks that have had their turn. When a track that is in it comes by chance again, all
tracks of the selection fall out of it, and a new round begins with that one. A track of another selection stays in it,
so nothing is heard twice only because the selection changed for a while. The next one is known before its turn, and is
in the round only once it has come.

**None is current** before the first `forward`, and when there is no track left that could be. As soon as there are
tracks then, `forward` is the step that follows, and no other comes before it.

| step | what it does |
|---|---|
| `tracks` | the tracks to choose from, the newest first: at the start, and whenever the selection or the library has changed. The current turn and those before it stay. Of those ahead stay the ones whose track is among them. But a turn that was chosen, has not come, and would play a track again in this round, goes when there is a track now that has not played |
| `next` | tells the one after the current one, and chooses it if it is not known. It stays the same until it has come. One that `cannot` be played loses its turn, and is in the round |
| `forward` | the one after the current one is the current one, chosen now if need be. When there is none, none is current |
| `back` | the one before is the current one. At the first it stays. It tells whether there was one to go to |
| `put` | this track plays now, in a turn right after the current one; what was ahead comes after it. If it is the next one already, that one comes. If it was chosen further ahead and has not come, it loses that turn. If it is the current one, it begins a new turn in the same place. It need not be one of the tracks. It is in the round |
| `passOver` | the current one cannot be played and loses its turn: on to the one before it when `back` had led to it and there is one, else to the next one that can be played. Whatever is removed or put back meanwhile, a turn to which `back` had led stays one while it is the current one, and when `putBack` makes it that again. The one before it is not asked whether it can be played: if it cannot, it is passed over next, and `back` had led to that one too |
| `remove` | the track is not for me, or deleted. It is no longer one of the tracks, and all its turns are passed by. If one of them is the current one, the one after it is now, and `back` has not led to that one. Nothing changes when the track is removed already: when it had no turn since, and was not among `tracks` again |
| `putBack` | that could not be saved: the last `remove` of the track is undone. The turns that it took away are again where they were, before the current one or ahead of it, and the current one stays. Those that an earlier one took, after which the track was among `tracks` again, stay away. When none is current, and the track was when it was removed, that turn is the current one again. A turn that was chosen and had not come is not there again. If a round has begun meanwhile, the track is not in it. `tracks` always follows, with this track when the selection has it |
| `forget` | another sitting: all turns before the current one are gone. The round stays |

### `order.test-vector.json`

It holds `cases`. Each is done from a new order, `steps` one after the other. A step says what it does and how it is
then:

- `do`: one of the steps above;
- `track`, for `put`, `remove` and `putBack`;
- `tracks`, for `tracks`;
- `cannot`, for `next` and `passOver`: those that cannot be played. Left out, all can;
- `chance`: what chance was asked in this step and what it gave, as `[place, of how many]`. `[1, 3]`: among three
  tracks, in the order of `tracks`, it gave the one at place 1, and the first has place 0. Left out, chance was not
  asked, and must not be;
- `next`, for `next` alone: the turn that it told, or null;
- `current`: the current turn, or null;
- `hasPrevious`: whether `back` has one to go to.

A track is one letter. A turn is the letter with a number, as `b2`: two with the same name in one case are the same
turn, and two with different names never are.

Two steps are not in the file, as only one of the apps has them: in the web app the current track goes on from another
place, on the Mac the track of the last time is the first one.

## The selection

Favourites, or one category or any with one mood or any: [the design](design/spec.md), section 2, has its labels and the
rule for what is offered when it holds no track. When a saved selection is read, a category or a mood that the library
no longer has is any.

`selection.test-vector.json` holds the names of a library, `categories` and `moods`, in their order, and

- `labels`: what each `selection` is called;
- `counts`: how many of the `tracks` each of the `selections` holds;
- `instead`: what is offered, `offers` in their order, when none of the `tracks` is in the `selection`;
- `saved`: what is `left` of a saved selection.

A selection is always `favourites`, `category` and `mood`. Null is any, and both are null for the Favourites. In
`tracks` each line is so many alike, `count`.

## The sitting

The session clock counts the seconds of sound in this sitting. Sound that begins 30 minutes or more after the last one
ended is the first of another sitting. Looked at that long after the last sound, the clock shows 0. On the
Mac a quit ends the sitting too.

So the clock is brought up to date at a time `now`, after so much `sound` that has ended just now. With `last`, the time
up to which sound was heard:

```
another sitting  =  now − sound − last ≥ 30 × 60
```

In another sitting `played` is that `sound`, and `last` is `now`. In the same one `sound` is added, and `last` is `now`
if there was any.

`sitting.test-vector.json` holds

- `cases`: each from a `start`, with `steps` one after the other. Each has the time `now` and the `sound`, whether
  another sitting begins with it, `isOver`, and then `played` and `last`;
- `faces`: what the clock shows at so many `seconds`. A part of a second is cut off.

All times are in seconds, `now` and `last` by any clock. An implementation gives each to within 0.000001.
