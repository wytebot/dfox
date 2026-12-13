class DfoxRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capacity = 4096;
    this.buffer = new Float32Array(this.capacity);
    this.offset = 0;
    this.startFrame = undefined;
    // Capture is explicitly closed by Stop. Previously `flush` only sent the
    // current chunk; process() kept recording until the main thread received
    // the acknowledgement and disconnected the node, adding extra audio.
    this.active = true;
    this.stopped = false;
    this.port.onmessage = (event) => {
      if (event.data && (event.data.type === 'flush' || event.data.type === 'stop') && !this.stopped) {
        this.stopped = true;
        this.active = false;
        this.flushChunk();
        this.port.postMessage({ type: 'flushed', startFrame: this.startFrame });
      }
    };
  }
  flushChunk() {
    if (!this.offset) return;
    const chunk = this.buffer.slice(0, this.offset);
    let peak = 0, sumSquares = 0;
    for (let i = 0; i < chunk.length; i++) {
      const value = chunk[i], magnitude = Math.abs(value);
      if (magnitude > peak) peak = magnitude;
      sumSquares += value * value;
    }
    const rms = chunk.length ? Math.sqrt(sumSquares / chunk.length) : 0;
    this.port.postMessage({ type: 'chunk', buffer: chunk.buffer, startFrame: this.startFrame, peak, rms }, [chunk.buffer]);
    this.buffer = new Float32Array(this.capacity);
    this.offset = 0;
  }
  process(inputs, outputs) {
    const input = inputs[0] && inputs[0][0];
    if (this.active && input && this.startFrame === undefined) this.startFrame = currentFrame;
    if (this.active && input) {
      let at = 0;
      while (at < input.length) {
        const count = Math.min(input.length - at, this.capacity - this.offset);
        this.buffer.set(input.subarray(at, at + count), this.offset);
        this.offset += count;
        at += count;
        if (this.offset === this.capacity) this.flushChunk();
      }
    }
    for (const output of outputs) for (const channel of output) channel.fill(0);
    return true;
  }
}
registerProcessor('dfox-recorder', DfoxRecorderProcessor);
