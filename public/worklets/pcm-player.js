/*
 * pcm-player: plays the live tutor's 16-bit PCM as one continuous stream.
 *
 * Chaining one AudioBufferSourceNode per 20 ms chunk makes Chrome play the
 * boundary sample twice whenever a start time lands on the output frame grid
 * (a 44.1 kHz device does this on every chunk): a one-sample spike 50 times a
 * second, heard as static. Queuing the samples here leaves no seams.
 *
 * Messages in: { type: "audio", samples: Int16Array } and { type: "clear" }.
 * An empty queue plays silence. Plain JS because worklets load outside the
 * module graph; served from public/ like pcm-capture.js.
 */
class PcmPlayerProcessor extends AudioWorkletProcessor {
	constructor() {
		super();
		this.queue = [];
		this.offset = 0;
		this.port.onmessage = (e) => {
			const m = e.data;
			if (!m) return;
			if (m.type === "clear") {
				this.queue = [];
				this.offset = 0;
			} else if (m.type === "audio" && m.samples && m.samples.length) {
				this.queue.push(m.samples);
			}
		};
	}

	process(_inputs, outputs) {
		const out = outputs[0][0];
		if (!out) return true;
		let i = 0;
		while (i < out.length && this.queue.length) {
			const head = this.queue[0];
			const take = Math.min(out.length - i, head.length - this.offset);
			for (let k = 0; k < take; k++) out[i + k] = head[this.offset + k] / 32768;
			i += take;
			this.offset += take;
			if (this.offset === head.length) {
				this.queue.shift();
				this.offset = 0;
			}
		}
		out.fill(0, i);
		return true;
	}
}

registerProcessor("pcm-player", PcmPlayerProcessor);
