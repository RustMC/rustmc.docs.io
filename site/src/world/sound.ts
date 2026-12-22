/*
 * The sound of the world, made while it plays: wind and birds above, crickets
 * at night, drips and a low hum in the caves, and a few slow notes.
 *
 * Why made here: no recordings to download and nobody else's music to license.
 * It is off until somebody switches it on.
 */
const NOTES = [146.8, 164.8, 185.0, 220.0, 246.9, 293.7, 329.6, 370.0, 440.0]; // D major, without the tense ones

export class Sound {
  on = false;
  private audio: AudioContext | null = null;
  private master!: GainNode;
  private echo!: ConvolverNode;
  private wind!: GainNode;
  private hum!: GainNode;
  private noise!: AudioBuffer;
  private next = { note: 2, drip: 3, bird: 1.5, cricket: 0.5 };
  private last = 4;

  toggle() {
    this.on = !this.on;
    if (this.on) this.build();
    if (this.audio) {
      this.audio.resume();
      this.master.gain.cancelScheduledValues(this.audio.currentTime);
      this.master.gain.linearRampToValueAtTime(this.on ? 0.7 : 0, this.audio.currentTime + (this.on ? 1.5 : 0.3));
    }
    return this.on;
  }

  /** Falls silent while the tab is hidden or the film plays. */
  rest(resting: boolean) {
    if (resting) this.audio?.suspend();
    else if (this.on) this.audio?.resume();
  }

  private build() {
    if (this.audio) return;
    const audio = (this.audio = new AudioContext());
    this.master = audio.createGain();
    this.master.gain.value = 0;
    this.master.connect(audio.destination);
    // Noise that dies away is all a room needs to sound like one.
    const room = audio.createBuffer(2, audio.sampleRate * 3.5, audio.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = room.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2;
    }
    this.echo = audio.createConvolver();
    this.echo.buffer = room;
    const wet = audio.createGain();
    wet.gain.value = 0.35;
    this.echo.connect(wet).connect(this.master);
    this.noise = audio.createBuffer(1, audio.sampleRate * 4, audio.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0, low = 0; i < data.length; i++) data[i] = low = low * 0.97 + (Math.random() * 2 - 1) * 0.08;
    const loop = audio.createBufferSource(), filter = audio.createBiquadFilter(), slow = audio.createOscillator(), depth = audio.createGain();
    loop.buffer = this.noise;
    loop.loop = true;
    filter.type = "bandpass";
    filter.frequency.value = 420;
    filter.Q.value = 0.4;
    slow.frequency.value = 0.09;
    depth.gain.value = 190;
    slow.connect(depth).connect(filter.frequency);
    this.wind = audio.createGain();
    this.wind.gain.value = 0;
    loop.connect(filter).connect(this.wind).connect(this.master);
    this.hum = audio.createGain();
    this.hum.gain.value = 0;
    for (const pitch of [55, 55.4, 82.6]) {
      const tone = audio.createOscillator();
      tone.frequency.value = pitch;
      tone.connect(this.hum);
      tone.start();
    }
    this.hum.connect(this.master);
    loop.start();
    slow.start();
  }

  /** One tone that swells and dies; `glide` bends its pitch on the way. */
  private tone(pitch: number, length: number, volume: number, type: OscillatorType = "sine", glide = 1, after = 0, out: AudioNode = this.master) {
    const audio = this.audio!, now = audio.currentTime + after;
    const source = audio.createOscillator(), gain = audio.createGain();
    source.type = type;
    source.frequency.setValueAtTime(pitch, now);
    source.frequency.exponentialRampToValueAtTime(pitch * glide, now + length);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.02, length / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
    source.connect(gain);
    gain.connect(out);
    gain.connect(this.echo);
    source.start(now);
    source.stop(now + length + 0.05);
  }

  /** The bang of TNT: a falling thump under a burst of noise. */
  bang(strength: number) {
    // Like digging, this answers a key press, so it is heard without the speaker button.
    this.build();
    const audio = this.audio!, out = this.on ? this.master : audio.destination;
    audio.resume();
    this.tone(95, 1.1, 0.8 * strength, "sine", 0.3, 0, out);
    const source = audio.createBufferSource(), gain = audio.createGain(), filter = audio.createBiquadFilter();
    source.buffer = this.noise;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2400, audio.currentTime);
    filter.frequency.exponentialRampToValueAtTime(90, audio.currentTime + 1.2);
    gain.gain.setValueAtTime(2.4 * strength, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 1.5);
    source.connect(filter).connect(gain);
    gain.connect(out);
    gain.connect(this.echo);
    source.start(0, Math.random());
    source.stop(audio.currentTime + 1.6);
  }

  /** `deep` is 0 in the open and 1 far underground, `night` 0 to 1. */
  step(dt: number, deep: number, night: number) {
    if (!this.audio || !this.on) return;
    const now = this.audio.currentTime;
    this.wind.gain.setTargetAtTime(0.5 * (1 - deep), now, 0.8);
    this.hum.gain.setTargetAtTime(0.035 * deep, now, 1.2);
    for (const key of Object.keys(this.next) as (keyof typeof this.next)[]) this.next[key] -= dt;
    if (this.next.note < 0) {
      // Steps to a neighbouring note, now and then with one above it.
      this.last = Math.min(NOTES.length - 1, Math.max(0, this.last + Math.round((Math.random() - 0.5) * 5)));
      const pitch = NOTES[this.last] * (deep > 0.5 ? 0.5 : 1);
      this.tone(pitch, 4.5, 0.075, "triangle");
      this.tone(pitch * 2, 2.6, 0.02);
      if (Math.random() < 0.35) this.tone(NOTES[(this.last + 2) % NOTES.length], 4, 0.05, "triangle", 1, 0.45);
      this.next.note = 1.6 + Math.random() * 4.2;
    }
    if (this.next.drip < 0) {
      if (deep > 0.4) this.tone(900 + Math.random() * 900, 0.16, 0.05, "sine", 1.7);
      this.next.drip = 0.8 + Math.random() * 3.5;
    }
    if (this.next.bird < 0) {
      if (deep < 0.3 && night < 0.3) {
        const pitch = 2100 + Math.random() * 1500, count = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) this.tone(pitch * (1 + i * 0.05), 0.11, 0.014, "sine", 1.25, i * 0.15);
      }
      this.next.bird = 1.8 + Math.random() * 5;
    }
    if (this.next.cricket < 0) {
      if (deep < 0.3 && night > 0.6) for (let i = 0; i < 4; i++) this.tone(4300, 0.03, 0.007, "triangle", 1, i * 0.055);
      this.next.cricket = 0.7 + Math.random() * 0.7;
    }
  }
}
