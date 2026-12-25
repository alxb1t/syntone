// The modulator: an AudioWorkletProcessor that multiplies its input by a gain locked to the track's beat.
//
//   gain(t) = 1 − depth · w(phase),   phase = frac(k · beatHz · (t − t0))
//
// t is the audio clock (currentFrame / sampleRate), t0 the context time of one of the track's beats, beatHz = BPM/60
// and k a whole number, so the rate k · beatHz is a whole multiple of the beat. w is a smooth periodic shape in [0, 1]
// with w(0) = 0: the gain is at its maximum (1) on every beat and dips between.
//
// One processor per playing track: each carries its own beat reference, so during a crossfade both tracks stay locked
// to their own grid. Live controls arrive as port messages and are smoothed so nothing clicks:
//   {k}          applied at the next beat boundary — every k has phase 0 on a beat, so the switch is continuous
//   {depth}      0..1, smoothed (~20 ms)
//   {bypass}     true/false, smoothed over ~3 ms — an instant A/B without a click
//   {sharpness}  0..1, smoothed (~20 ms): 0 = raised cosine, towards 1 = a squarer wave
//   {stop: true} the processor ends

const TWO_PI = 2 * Math.PI;

function shape(phase, sharpness) {
  const c = Math.cos(TWO_PI * phase);
  const beta = 12 * sharpness;
  if (beta < 1e-3) return 0.5 - 0.5 * c; // raised cosine
  return 0.5 - (0.5 * Math.tanh(beta * c)) / Math.tanh(beta);
}

class FocusModulator extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions || {};
    this.beatHz = o.beatHz || 0; // 0: no beat known → pass through
    this.t0 = o.t0 || 0;
    this.k = o.k || 0;
    this.pendingK = null;
    this.depth = this.depthTarget = o.depth ?? 0.5;
    this.mix = this.mixTarget = o.bypass ? 0 : 1;
    this.sharp = this.sharpTarget = o.sharpness ?? 0;
    this.slow = 1 - Math.exp(-1 / (0.02 * sampleRate));
    this.fast = 1 - Math.exp(-1 / (0.003 * sampleRate));
    this.lastBeat = null;
    this.alive = true;
    this.port.onmessage = (e) => {
      const m = e.data;
      if ("k" in m) this.pendingK = m.k;
      if ("depth" in m) this.depthTarget = m.depth;
      if ("bypass" in m) this.mixTarget = m.bypass ? 0 : 1;
      if ("sharpness" in m) this.sharpTarget = m.sharpness;
      if (m.stop) this.alive = false;
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    const n = output[0].length;
    const locked = this.beatHz > 0 && this.k > 0;
    for (let i = 0; i < n; i++) {
      this.depth += (this.depthTarget - this.depth) * this.slow;
      this.mix += (this.mixTarget - this.mix) * this.fast;
      this.sharp += (this.sharpTarget - this.sharp) * this.slow;
      let g = 1;
      if (locked) {
        const t = (currentFrame + i) / sampleRate;
        const beats = this.beatHz * (t - this.t0);
        const beat = Math.floor(beats);
        if (this.pendingK !== null && this.lastBeat !== null && beat !== this.lastBeat) {
          this.k = this.pendingK;
          this.pendingK = null;
        }
        this.lastBeat = beat;
        const x = this.k * beats;
        g = 1 - this.depth * this.mix * shape(x - Math.floor(x), this.sharp);
      } else if (this.pendingK !== null && this.beatHz > 0) {
        this.k = this.pendingK;
        this.pendingK = null;
      }
      for (let ch = 0; ch < output.length; ch++) {
        const src = input.length ? input[Math.min(ch, input.length - 1)] : null;
        output[ch][i] = src ? src[i] * g : 0;
      }
    }
    return this.alive;
  }
}

registerProcessor("focus-modulator", FocusModulator);
