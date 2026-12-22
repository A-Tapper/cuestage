import { SOUND_IDS, type SoundId, type SoundCommand } from "@annual/shared";

export const clips: Record<SoundId, { label:string; emoji:string; color:string; seconds:number }> = {
  laughter: { label:"Смех зала", emoji:"😂", color:"#fff1c8", seconds:3.96 },
  applause: { label:"Аплодисменты", emoji:"👏", color:"#ffdfcc", seconds:3.55 },
  fanfare: { label:"Фанфары", emoji:"🎺", color:"#e9e1ff", seconds:2.78 },
  drumroll: { label:"Барабанная дробь", emoji:"🥁", color:"#ffdae5", seconds:2.85 },
  rimshot: { label:"Ба-дум-тсс", emoji:"😏", color:"#ffe7b5", seconds:1.67 },
  crickets: { label:"Сверчки", emoji:"🦗", color:"#e1f4ca", seconds:3.07 },
  correct: { label:"Верно", emoji:"✅", color:"#ccf3e5", seconds:1.36 },
  buzzer: { label:"Ошибка", emoji:"❌", color:"#ffded7", seconds:.92 },
  trombone: { label:"Грустный тромбон", emoji:"🫠", color:"#dceaff", seconds:2.99 },
  boing: { label:"Пружинка", emoji:"🌀", color:"#cef1fb", seconds:1.32 }
};

// One short, decoded sample at a time. Never start a delayed preview after
// the operator has stopped it, selected another clip or left the soundboard.
export class SoundPlayer {
  private context = new AudioContext();
  private gain = this.context.createGain();
  private samples = new Map<SoundId, AudioBuffer>();
  private source?: AudioBufferSourceNode;
  private generation = 0;
  private loading?: Promise<void>;

  constructor(onState?: () => void) {
    this.gain.connect(this.context.destination);
    this.context.onstatechange = onState ?? null;
  }

  get ready() {
    return this.context.state === "running" && this.samples.size === SOUND_IDS.length;
  }

  prepare() {
    // resume must be invoked directly from the user gesture on the output device.
    const running = this.context.resume();
    this.loading ??= Promise.all(SOUND_IDS.map(async id => {
      const url = new URL(`./clips/${id}.mp3`, import.meta.url);
      const response = await fetch(url);
      if (!response.ok) throw new Error("Missing audio clip");
      this.samples.set(id, await this.context.decodeAudioData(await response.arrayBuffer()));
    })).then(() => {}).catch(error => {
      this.loading = undefined;
      throw error;
    });
    return Promise.all([running, this.loading]);
  }

  stop() {
    this.generation++;
    if (this.source) {
      this.source.onended = null;
      this.source.stop();
      this.source.disconnect();
      this.source = undefined;
    }
  }

  command(command: SoundCommand, ended?: () => void) {
    if (command.action === "stop") return this.stop();
    if (command.action === "volume") {
      this.gain.gain.setTargetAtTime(command.volume, this.context.currentTime, .012);
      return;
    }
    this.stop();
    if (!this.ready) return;
    const source = this.context.createBufferSource();
    source.buffer = this.samples.get(command.id)!;
    this.gain.gain.cancelScheduledValues(this.context.currentTime);
    this.gain.gain.value = command.volume;
    source.connect(this.gain);
    source.onended = () => {
      source.disconnect();
      if (this.source === source) {
        this.source = undefined;
        ended?.();
      }
    };
    this.source = source;
    source.start();
  }

  async preview(id: SoundId, volume: number, ended: () => void) {
    this.stop();
    const generation = this.generation;
    await this.prepare();
    if (this.generation === generation) this.command({action:"play", id, volume}, ended);
  }

  close() {
    this.stop();
    this.context.onstatechange = null;
    void this.context.close();
  }
}
