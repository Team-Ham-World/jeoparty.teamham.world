import { channelFor, clips, type Channel, type Clip } from "./cues";

interface Playing {
  clip: Clip;
  source: AudioBufferSourceNode;
  gain: GainNode;
  start: number;
  offset: number;
}

/** One mixer per screen, created by a click. Nothing waits for audio in the
 * game path. Each channel loads only when first switched on. */
export class SoundPlayer {
  private readonly context = new AudioContext();
  private readonly master = this.context.createGain();
  private readonly buffers = new Map<Clip, AudioBuffer>();
  private readonly playing: Partial<Record<Channel, Playing>> = {};
  private readonly loading: Partial<Record<Channel, AbortController>> = {};

  constructor(volume: number, onInterrupted: (interrupted: boolean) => void) {
    this.master.gain.value = volume / 100;
    this.master.connect(this.context.destination);
    this.context.onstatechange = () => onInterrupted(this.context.state !== "running");
  }

  /** A browser can require a fresh user gesture after an interruption.
   * Leave the interrupted indicator in place until a state change confirms recovery. */
  resume() {
    void this.context.resume().catch(() => {});
  }

  /** Returns false if the user cancelled this attempt. A real error is
   * reported only to the switch that started it. */
  async enable(channel: Channel): Promise<boolean> {
    // Resume in the user gesture. With no audio output, some browsers leave
    // resume() pending forever, even after decoding every file.
    this.cancelLoad(channel);
    const controller = new AbortController();
    this.loading[channel] = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    try {
      await Promise.race([
        Promise.all([
          this.context.resume(),
          ...clips[channel].map((clip) => this.load(clip, controller.signal)),
        ]),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener("abort", () => reject(controller.signal.reason));
        }),
      ]);
      return this.loading[channel] === controller;
    } catch (error) {
      if (this.loading[channel] !== controller) return false;
      controller.abort();
      throw error;
    } finally {
      window.clearTimeout(timeout);
      if (this.loading[channel] === controller) delete this.loading[channel];
    }
  }

  cancelLoad(channel: Channel) {
    this.loading[channel]?.abort();
    delete this.loading[channel];
  }

  private async load(clip: Clip, signal: AbortSignal) {
    if (this.buffers.has(clip)) return;
    const response = await fetch(`/audio/${clip}.mp3`, { signal });
    if (!response.ok) throw new Error("Could not load sound");
    this.buffers.set(clip, await this.context.decodeAudioData(await response.arrayBuffer()));
  }

  setVolume(volume: number) {
    this.master.gain.setTargetAtTime(volume / 100, this.context.currentTime, 0.012);
  }

  play(clip: Clip, { rate = 1, delay = 0, offset = 0, level = 1 } = {}) {
    const buffer = this.buffers.get(clip);
    // Never queue a backlog of cues on a sleeping device.
    if (!buffer || this.context.state !== "running" || offset >= buffer.duration) return;
    const channel = channelFor(clip);
    this.stop(channel);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.context.createGain();
    source.connect(gain).connect(this.master);
    const start = this.context.currentTime + delay;
    gain.gain.value = level;
    if (offset > 0) {
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(level, start + 0.15);
    }
    source.start(start, offset);
    this.playing[channel] = { clip, source, gain, start, offset };
  }

  /** Cancel a scheduled start or fade a playing clip without a click. The
   * returned position lets an untimed theme resume where it left off. */
  stop(channel: Channel, only?: Clip): number | null {
    const track = this.playing[channel];
    if (!track || (only && track.clip !== only)) return null;
    delete this.playing[channel];
    const now = this.context.currentTime;
    if (track.start > now || this.context.state !== "running") {
      track.source.stop();
      return track.offset + Math.max(0, now - track.start);
    }
    track.gain.gain.cancelScheduledValues(now);
    track.gain.gain.setTargetAtTime(0, now, 0.012);
    track.source.stop(now + 0.07);
    return track.offset + now - track.start;
  }

  close() {
    this.context.onstatechange = null;
    this.cancelLoad("music");
    this.cancelLoad("effects");
    void this.context.close();
  }
}
