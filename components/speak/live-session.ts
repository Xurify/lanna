"use client";

import { createAudioContext, primeAudioElement } from "@/components/audio-unlock";
import { encodeWav, transcribeClip } from "@/components/speak/recorder";
import {
	openTransport,
	PHONIC_OUTPUT_RATE,
	type PreparedPlayback,
	type Transport,
} from "@/components/speak/live-transports";
import { reportVoiceUsage } from "@/components/voice-usage-report";
import { emptyRealtimeTokens } from "@/src/core";
import {
	mergeTurns,
	pcmChunks,
	type LiveCallInput,
	type LiveStart,
	type LiveToolEvent,
	type LiveTurn,
} from "@/src/core";

const RATE = 16_000;
const SEND_SAMPLES = 320;
const FLOOR = 0.016;
const levelOf = (rms: number) => Math.min(1, Math.max(0, (20 * Math.log10(rms + 1e-6) + 50) / 40));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type LocalTurn = LiveTurn & { clip: Int16Array[] };

export type LivePhase = "connecting" | "live" | "ending" | "ended";

interface LiveCallbacks {
	onPhase: (phase: LivePhase, note?: string) => void;
	onTurns: (turns: LiveTurn[]) => void;
	onTool: (event: LiveToolEvent) => void;
	onLevel: (level: number) => void;
	onSpeaker?: (who: "tutor" | "learner" | null) => void;
	onNotice: (text: string) => void;
	onFinish: (input: LiveCallInput | null, reason: string) => void;
}

export class LiveCall {
	readonly start: LiveStart;
	private cb: LiveCallbacks;
	private transport: Transport | null = null;
	private mic: AudioContext | null = null;
	private micRate = RATE;
	private node: AudioWorkletNode | null = null;
	private stream: MediaStream | null = null;
	private carry: Int16Array | null = null;
	private turns: LocalTurn[] = [];
	private tools: LiveToolEvent[] = [];
	private pauses: number[] = [];
	private openLearner: LocalTurn | null = null;
	private openTutor: LocalTurn | null = null;
	private quietSince: number | null = null;
	private quietCounted = false;
	private conversationId: string | undefined;
	private approx = false;
	private finished = false;
	private t0 = Date.now();
	private startedAt = new Date().toISOString();
	private connectedAt: number | null = null;

	constructor(start: LiveStart, cb: LiveCallbacks) {
		this.start = start;
		this.cb = cb;
	}

	private ms(): number {
		return Date.now() - this.t0;
	}

	private visible(): LiveTurn[] {
		return mergeTurns(this.turns.map(({ clip: _clip, ...turn }) => turn));
	}

	private emit(): void {
		this.cb.onTurns(this.visible());
	}

	async begin(): Promise<void> {
		this.cb.onPhase("connecting");
		this.t0 = Date.now();
		this.startedAt = new Date().toISOString();
		// WebKit requires both capture AudioContext and playback audio objects to be
		// created/primed synchronously inside the Call tap before awaiting getUserMedia.
		const micContext = createAudioContext(RATE);
		if (!micContext) throw new Error("Audio capture is not supported in this browser.");
		this.mic = micContext;
		this.micRate = micContext.sampleRate || RATE;
		if (micContext.state === "suspended") void micContext.resume().catch(() => {});
		const preparedPlayback = this.preparePlayback();
		try {
			await this.openMic(micContext);
			if (this.finished) {
				this.releasePreparedPlayback(preparedPlayback);
				return;
			}
			this.transport = openTransport(
				this.start,
				this.stream!,
				{
					onLearnerStart: () => {
						if (this.openTutor?.text.trim()) this.openTutor.interrupted = true;
						this.stopPlayback();
						this.closeTutor();
						this.openLearnerTurn();
					},
					onLearnerEnd: () => this.closeLearner(),
					onLearnerText: (text) => this.attachLearnerText(text),
					onTutorStart: () => this.openTutorTurn(),
					onTutorText: (text) => this.appendTutor(text),
					onTutorEnd: () => this.closeTutor(),
					onTool: (name, params) => this.applyTool(name, params),
					onNotice: (text) => this.cb.onNotice(text),
					onClosed: () => {
						if (this.finished) return;
						void this.finish(this.turns.length > 0 ? "The call dropped." : "The call disconnected before starting.");
					},
					onConversation: (id) => {
						this.conversationId = id;
					},
				},
				preparedPlayback,
			);
			await this.transport.start();
			if (this.finished) return;
			this.connectedAt = Date.now();
			this.cb.onPhase("live");
		} catch (error) {
			if (!this.transport) this.releasePreparedPlayback(preparedPlayback);
			throw error;
		}
	}

	private preparePlayback(): PreparedPlayback {
		if (this.start.provider === "openai") {
			if (typeof Audio === "undefined") return {};
			const audio = new Audio();
			primeAudioElement(audio);
			return { audio };
		}
		const outputContext = createAudioContext(PHONIC_OUTPUT_RATE);
		if (outputContext?.state === "suspended") void outputContext.resume().catch(() => {});
		return outputContext ? { outputContext } : {};
	}

	private releasePreparedPlayback(prepared: PreparedPlayback): void {
		if (prepared.outputContext) void prepared.outputContext.close().catch(() => undefined);
		if (prepared.audio) {
			prepared.audio.pause();
			prepared.audio.removeAttribute("src");
		}
	}

	private async openMic(context: AudioContext): Promise<void> {
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({
				audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
			});
		} catch (failure) {
			if (
				failure instanceof DOMException &&
				(failure.name === "NotAllowedError" || failure.name === "PermissionDeniedError")
			) {
				throw new Error(
					"The browser did not allow the microphone. Allow microphone access in the address bar and try again.",
				);
			}
			if (failure instanceof DOMException && failure.name === "NotFoundError") {
				throw new Error("No microphone was found on this device.");
			}
			throw new Error("Could not open the microphone. Check your browser permissions and try again.");
		}
		if (this.finished) {
			stream.getTracks().forEach((track) => track.stop());
			return;
		}
		this.stream = stream;
		await context.audioWorklet.addModule("/worklets/pcm-capture.js");
		if (this.finished) return;
		if (context.state === "suspended") await context.resume();
		const source = context.createMediaStreamSource(stream);
		const node = new AudioWorkletNode(context, "pcm-capture");
		this.node = node;
		node.port.onmessage = (event: MessageEvent) => {
			const message = event.data as { type?: string; rms?: number; buffer?: ArrayBuffer };
			if (message.type === "audio" && message.buffer) this.onSamples(new Int16Array(message.buffer));
			else if (message.type === "level") this.onLevel(message.rms ?? 0);
		};
		source.connect(node);
		node.connect(context.destination);
	}

	private onSamples(frame: Int16Array): void {
		if (this.openLearner) this.openLearner.clip.push(frame);
		if (!this.transport?.sendsPcm) return;
		const { chunks, carry } = pcmChunks(this.carry, frame, SEND_SAMPLES);
		this.carry = carry;
		for (const chunk of chunks) this.transport.sendPcm(chunk);
	}

	private onLevel(rms: number): void {
		const level = levelOf(rms);
		this.cb.onLevel(level);
		if (!this.openLearner) {
			this.quietSince = null;
			return;
		}
		const now = Date.now();
		if (rms > FLOOR) {
			if (this.quietSince !== null && !this.quietCounted && now - this.quietSince >= 1000)
				this.pauses.push(now - this.quietSince);
			this.quietSince = null;
			this.quietCounted = false;
		} else {
			this.quietSince ??= now;
			if (now - this.quietSince >= 1000) this.quietCounted = true;
		}
	}

	private openLearnerTurn(): void {
		const at = this.ms();
		const turn: LocalTurn = { role: "learner", text: "", start: at, end: at, clip: [] };
		this.turns.push(turn);
		this.openLearner = turn;
		this.cb.onSpeaker?.("learner");
	}

	private closeLearner(): void {
		if (!this.openLearner) return;
		this.cb.onSpeaker?.(null);
		if (this.quietSince !== null && this.quietCounted) this.pauses.push(this.ms() - this.quietSince);
		this.quietSince = null;
		this.openLearner.end = this.ms();
		this.openLearner = null;
		this.emit();
	}

	private attachLearnerText(text: string): void {
		const clean = text.replace(/\s+/g, " ").trim();
		if (!clean) return;
		let turn = this.openLearner;
		if (!turn) {
			for (let i = this.turns.length - 1; i >= 0; i--) {
				const last = this.turns[i]!;
				if (last.role === "learner" && !last.text.trim()) {
					turn = last;
					break;
				}
			}
		}
		if (!turn) {
			this.openLearnerTurn();
			turn = this.openLearner!;
		}
		turn.text = turn.text ? `${turn.text} ${clean}` : clean;
		turn.approximate = true;
		turn.end = Math.max(turn.end, this.ms());
		this.emit();
	}

	private openTutorTurn(): void {
		const at = this.ms();
		const turn: LocalTurn = { role: "tutor", text: "", start: at, end: at, clip: [] };
		this.turns.push(turn);
		this.openTutor = turn;
		this.cb.onSpeaker?.("tutor");
	}

	private closeTutor(): void {
		if (!this.openTutor) return;
		this.cb.onSpeaker?.(null);
		this.openTutor.end = this.ms();
		this.openTutor = null;
		this.emit();
	}

	private appendTutor(text: string): void {
		const clean = text.replace(/\s+/g, " ").trim();
		if (!clean) return;
		if (!this.openTutor) this.openTutorTurn();
		const turn = this.openTutor!;
		turn.text = turn.text ? `${turn.text} ${clean}` : clean;
		turn.end = this.ms();
		this.emit();
	}

	private stopPlayback(): void {
		this.transport?.stopPlayback();
	}

	private applyTool(name: string, p: Record<string, unknown>): void {
		const at = this.ms();
		const text = (key: string) => (typeof p[key] === "string" ? String(p[key]) : "");
		let event: LiveToolEvent | null = null;
		if (name === "prompt_repair")
			event = { tool: "prompt_repair", at, yours: text("yours"), hint: text("hint"), kind: text("kind") };
		else if (name === "vault_word_used") event = { tool: "vault_word_used", at, lemma: text("lemma") };
		else if (name === "new_chunk") event = { tool: "new_chunk", at, sk: text("sk"), en: text("en") };
		else if (name === "filler_used") event = { tool: "filler_used", at, lemma: text("lemma") };
		else if (name === "end_talk") event = { tool: "end_talk", at };
		if (!event) return;
		this.tools.push(event);
		this.cb.onTool(event);
		if (name === "end_talk") setTimeout(() => void this.finish("You ended the talk."), 600);
	}

	private reportUsage(): void {
		if (this.connectedAt === null || !this.transport) return;
		const seconds = (Date.now() - this.connectedAt) / 1000;
		this.connectedAt = null;
		if (this.start.provider === "phonic") {
			reportVoiceUsage({ service: "phonic", feature: "live", model: "phonic", seconds, topic: this.start.title });
			return;
		}
		reportVoiceUsage({
			service: "openai-realtime",
			feature: "live",
			model: this.start.model,
			seconds,
			topic: this.start.title,
			tokens: this.transport.usage() ?? emptyRealtimeTokens(),
		});
	}

	abort(): void {
		if (this.finished) return;
		this.finished = true;
		this.reportUsage();
		this.transport?.close();
		this.transport = null;
		this.stream?.getTracks().forEach((t) => t.stop());
		this.stream = null;
		void this.mic?.close().catch(() => undefined);
		this.mic = null;
	}

	async finish(reason: string): Promise<void> {
		if (this.finished) return;
		this.finished = true;
		this.cb.onPhase("ending");
		this.transport?.stopPlayback();
		this.closeTutor();
		this.closeLearner();
		await sleep(400);
		this.reportUsage();
		this.transport?.close();
		this.transport = null;
		this.stream?.getTracks().forEach((t) => t.stop());
		this.stream = null;
		void this.mic?.close().catch(() => undefined);
		this.mic = null;
		if (!this.turns.some((t) => t.role === "learner" && t.text.trim())) {
			this.cb.onPhase("ended");
			this.cb.onFinish(null, reason);
			return;
		}
		await this.relisten();
		this.approx = this.turns.some((t) => t.role === "learner" && t.approximate === true);
		const endedAt = new Date().toISOString();
		const input: LiveCallInput = {
			kind: this.start.kind,
			ref: this.start.ref,
			title: this.start.title,
			turns: this.visible(),
			pausesMs: this.pauses,
			approximate: this.approx,
			startedAt: this.startedAt,
			endedAt,
			tools: this.tools,
			...(this.conversationId ? { conversationId: this.conversationId } : {}),
		};
		this.cb.onPhase("ended");
		this.cb.onFinish(input, reason);
	}

	private async relisten(): Promise<void> {
		const spoken = this.turns.filter((turn) => turn.role === "learner" && turn.clip.length > 0).slice(0, 12);
		if (!spoken.length) return;
		this.cb.onNotice("Listening back to what you said…");
		let local = 0;
		let missingKey = false;
		let failed = false;
		for (const turn of spoken) {
			try {
				const wav = encodeWav(turn.clip, this.micRate);
				const text = await transcribeClip(wav);
				if (text) {
					turn.text = text;
					delete turn.approximate;
					local++;
				}
			} catch (failure) {
				const message = failure instanceof Error ? failure.message : String(failure);
				if (/No speech-to-text key/i.test(message)) missingKey = true;
				else failed = true;
			}
		}
		this.approx = this.turns.some((turn) => turn.role === "learner" && turn.approximate === true);
		if (local > 0) this.cb.onNotice("");
		else if (missingKey)
			this.cb.onNotice(
				"No speech-to-text key, so your lines are the voice engine's transcript: the counts are exact, the wording may be approximate.",
			);
		else if (failed)
			this.cb.onNotice(
				"Could not check the recording right now, so your lines are the voice engine's transcript: the counts are exact, the wording may be approximate.",
			);
		this.emit();
	}
}
