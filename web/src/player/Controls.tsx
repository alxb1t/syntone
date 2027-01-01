/** The controls of the one player, for Listen and for the bar, which give them their places. */

import { Like, Next, NotForMe, Play, Previous, PulseControl, ScrubBar, Volume } from '../parts';
import type { Track } from './library';
import { usePlace, usePlayer, usePlayerPart, useThePlayer } from './PlayerProvider';

interface Size {
  /** As in the bar. */
  small?: boolean;
}

export function Transport({ small }: Size) {
  const { player, track, hasPrevious, playing } = usePlayer();
  const skip = small ? 40 : 48;
  return (
    <>
      <Previous
        size={skip}
        disabled={!track}
        // Not `disabled`, which would lose the focus when a press has led to the first track.
        aria-disabled={!hasPrevious}
        onClick={player.previous}
      />
      <Play
        size={small ? 48 : 72}
        playing={playing}
        disabled={!track}
        onClick={playing ? player.pause : player.play}
      />
      <Next size={skip} disabled={!track} onClick={player.next} />
    </>
  );
}

/** For a row of a list of tracks: plays the track of this row, or when it is the current one, pauses and goes on. */
export function PlayTrack({ id, name }: Pick<Track, 'id' | 'name'>) {
  const player = useThePlayer();
  const isCurrent = usePlayerPart(({ track }) => track?.id === id);
  const isPlaying = usePlayerPart(({ track, playing }) => playing && track?.id === id);
  return (
    <Play
      size={32}
      playing={isPlaying}
      aria-label={`${isPlaying ? 'Pause' : 'Play'} ${name}`}
      onClick={() => {
        if (isPlaying) player.pause();
        else if (isCurrent) player.play();
        else player.playTrack(id);
      }}
    />
  );
}

/** What is said of the track that plays. */
export function Verdicts({ small }: Size) {
  const { player, track } = usePlayer();
  const size = small ? 40 : 44;
  return (
    <>
      <Like
        size={size}
        disabled={!track}
        liked={track?.liked ?? false}
        onChange={(liked) => {
          if (track) player.setLiked(track.id, liked);
        }}
      />
      <NotForMe
        size={size}
        disabled={!track}
        track={track?.id ?? ''}
        about={track?.name}
        onRemove={(id) => {
          void player.notForMe(id);
        }}
      />
    </>
  );
}

/** Where the current track is, and the way to another place in it. By itself, so that each second draws nothing else. */
export function Place({ className }: { className?: string }) {
  const player = useThePlayer();
  const track = usePlayerPart(({ track }) => track);
  const place = usePlace();
  if (!track) return null;
  return (
    <ScrubBar
      track={track.id}
      name={track.name}
      place={place}
      length={track.length}
      onSeek={player.seek}
      className={className}
    />
  );
}

/** With its word before it. It counts for the mood of the current track. */
export function Pulse({ className }: { className?: string }) {
  const { player, track, pulse } = usePlayer();
  return (
    <div className={className} title={track && `For all ${track.mood} tracks`}>
      <span>Pulse</span>
      <PulseControl strength={pulse} disabled={!track} onChange={player.setPulse} />
    </div>
  );
}

export function VolumeSlider({ className }: { className?: string }) {
  const { player, volume } = usePlayer();
  return <Volume className={className} volume={volume} onChange={player.setVolume} />;
}
