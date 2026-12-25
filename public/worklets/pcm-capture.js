// The microphone, as 16-bit sound. Runs on the browser's audio thread, in blocks of 128 samples.
//
//   { type: "level", rms }     after every block, from 0 to 1
//   { type: "audio", buffer }  every 2048 samples
//   { type: "flushed" }        the answer to { type: "flush" }, after a last "audio" with what was left
//
// A worklet loads as a plain file, outside the bundle.
class PcmCaptureProcessor extends AudioWorkletProcessor {
	constructor() {
		super();
		this.frame = new Int16Array(2048);
		this.count = 0;
		this.port.onmessage = (e) => {
			if (!e.data || e.data.type !== "flush") return;
			if (this.count > 0) {
				const tail = this.frame.slice(0, this.count);
				this.port.postMessage({ type: "audio", buffer: tail }, [tail.buffer]);
				this.frame = new Int16Array(2048);
				this.count = 0;
			}
			this.port.postMessage({ type: "flushed" });
		};
	}

	process(inputs) {
		const channel = inputs[0] && inputs[0][0];
		if (!channel) return true; // no input yet — stay alive

		// RMS for the meter (float domain, before conversion).
		let sumSquares = 0;
		for (let i = 0; i < channel.length; i++) sumSquares += channel[i] * channel[i];
		this.port.postMessage({ type: "level", rms: Math.sqrt(sumSquares / channel.length) });

		// Float32 → Int16 (clamp first: a hot mic can exceed ±1.0).
		for (let i = 0; i < channel.length; i++) {
			const s = Math.max(-1, Math.min(1, channel[i]));
			this.frame[this.count++] = s < 0 ? s * 0x8000 : s * 0x7fff;
			if (this.count === this.frame.length) {
				this.port.postMessage({ type: "audio", buffer: this.frame }, [this.frame.buffer]);
				this.frame = new Int16Array(2048);
				this.count = 0;
			}
		}
		return true;
	}
}

registerProcessor("pcm-capture", PcmCaptureProcessor);
