export class SonifyAudio {
  private ctx: AudioContext;
  masterGain: number = 0.5;

  constructor() {
    this.ctx = new AudioContext();
  }

  playNote(pan: number, frequency: number, gain: number, decay: number): void {
    const now = this.ctx.currentTime;

    const oscillator = this.ctx.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, now);

    const gainNode = this.ctx.createGain();
    gainNode.gain.setValueAtTime(0, now);
    // Quick attack
    gainNode.gain.linearRampToValueAtTime(gain * this.masterGain, now + 0.01);
    // Exponential decay
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.01 + decay);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);

    oscillator.connect(gainNode);
    gainNode.connect(panner);
    panner.connect(this.ctx.destination);

    oscillator.start(now);
    oscillator.stop(now + 0.01 + decay + 0.05);

    oscillator.onended = () => {
      oscillator.disconnect();
      gainNode.disconnect();
      panner.disconnect();
    };
  }

  async resume(): Promise<void> {
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }
}
