class DfoxRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capacity = 4096;
    this.buffer = new Float32Array(this.capacity);
    this.offset = 0;
    this.startFrame = undefined;
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === 'flush') {
        this.flushChunk();
        this.port.postMessage({ type: 'flushed', startFrame: this.startFrame });
      }
    };
  }
  flushChunk() {
    if (!this.offset) return;
    const chunk = this.buffer.slice(0, this.offset);
    this.port.postMessage({ type: 'chunk', buffer: chunk.buffer, startFrame: this.startFrame }, [chunk.buffer]);
    this.buffer = new Float32Array(this.capacity);
    this.offset = 0;
  }
  process(inputs, outputs) {
    const input = inputs[0] && inputs[0][0];
    if (input && this.startFrame === undefined) this.startFrame = currentFrame;
    if (input) {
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
