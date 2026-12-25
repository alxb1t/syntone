import modulatorUrl from './modulator.ts?worker&url';
import type { ModulatorOptions, ToModulator } from './modulator';

/** Once for each audio context, before its first `Voice`. */
export function addModulator(context: BaseAudioContext): Promise<void> {
  return context.audioWorklet.addModule(modulatorUrl);
}

/** One track that sounds, once, with its own pulse: the audio ─▶ its modulator ─▶ the output. */
export class Voice {
  private readonly source: AudioBufferSourceNode;
  private readonly modulator: AudioWorkletNode;

  /** `at` is the time of the audio context at which the track starts. It has to be still to come. */
  constructor(
    context: BaseAudioContext,
    audio: AudioBuffer,
    { beats, depth, at }: { beats: readonly number[]; depth: number; at: number },
    onEnded: () => void,
  ) {
    this.source = new AudioBufferSourceNode(context, { buffer: audio });
    this.modulator = new AudioWorkletNode(context, 'modulator', {
      channelCount: 2,
      channelCountMode: 'explicit',
      outputChannelCount: [2],
      processorOptions: { beats, start: at, depth } satisfies ModulatorOptions,
    });
    this.source.connect(this.modulator).connect(context.destination);
    this.source.onended = () => {
      this.tell('over');
      this.modulator.disconnect();
      onEnded();
    };
    this.source.start(at);
  }

  setDepth(depth: number) {
    this.tell({ depth });
  }

  private tell(message: ToModulator) {
    this.modulator.port.postMessage(message);
  }
}
