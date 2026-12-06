class RouteNoteMic extends AudioWorkletProcessor {
  phase = 0;
  sum = 0;
  count = 0;
  sample = 0;
  frame = new DataView(new ArrayBuffer(1024));
  capturing = false;

  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (data === 'start') {
        this.phase = 0;
        this.sum = 0;
        this.count = 0;
        this.capturing = true;
      } else if (data === 'stop') {
        this.capturing = false;
        if (this.sample) this.flush();
        this.port.postMessage('flushed');
      }
    };
  }

  flush() {
    const output = this.sample === 512 ? this.frame.buffer : this.frame.buffer.slice(0, this.sample * 2);
    this.port.postMessage(output, [output]);
    this.frame = new DataView(new ArrayBuffer(1024));
    this.sample = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!this.capturing || !channel) return true;
    for (const value of channel) {
      this.sum += value;
      this.count++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      const pcm = Math.max(-1, Math.min(1, this.sum / this.count));
      this.frame.setInt16(this.sample++ * 2, pcm < 0 ? pcm * 32768 : pcm * 32767, true);
      this.sum = 0;
      this.count = 0;
      if (this.sample === 512) this.flush();
    }
    return true;
  }
}
registerProcessor('routenote-mic', RouteNoteMic);
