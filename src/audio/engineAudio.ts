import type { EnginePreset, FuelType } from '../sim/enginePresets';
import type { ForcedInductionMode, SimState } from '../sim/drivetrainPhysics';

export type ExhaustPopMode = 'off' | 'mild' | 'loud';

const POP_MODE_GAINS: Record<ExhaustPopMode, number> = {
  off: 0,
  mild: 0.65,
  loud: 1.35,
};

export class EngineAudioEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private masterGain: GainNode | null = null;
  private isInitialized = false;
  private isInitializing = false;
  private muted = false;
  private volume = 0.65;
  private currentPreset: EnginePreset | null = null;
  private currentFuel: FuelType = 'gasoline';

  public async init(preset: EnginePreset, fuelType: FuelType = 'gasoline'): Promise<boolean> {
    this.currentPreset = preset;
    this.currentFuel = fuelType;

    if (this.isInitialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      this.applyPreset(preset, fuelType);
      return true;
    }

    if (this.isInitializing) return false;
    this.isInitializing = true;

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.ctx = ctx;

      await ctx.audioWorklet.addModule('/engine-audio-processor.js');

      const node = new AudioWorkletNode(ctx, 'engine-audio-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });

      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : 1;

      node.connect(gain);
      gain.connect(ctx.destination);

      this.workletNode = node;
      this.masterGain = gain;
      this.isInitialized = true;
      this.isInitializing = false;

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      this.applyPreset(preset, fuelType);
      return true;
    } catch (err) {
      console.error('Failed to initialize EngineAudioEngine:', err);
      this.isInitializing = false;
      return false;
    }
  }

  public applyPreset(preset: EnginePreset, fuelType: FuelType = this.currentFuel): void {
    this.currentPreset = preset;
    this.currentFuel = fuelType;
    if (!this.workletNode) return;

    this.workletNode.port.postMessage({
      type: 'config',
      firingAngles: preset.firingAnglesDeg,
      strokeCycle: preset.strokeCycle,
      isCrossplane:
        preset.layout === 'v' &&
        (preset.cylinders === 8 || preset.cylinders === 2) &&
        (fuelType === 'gasoline' || fuelType === 'nitro'),
      isBoxer: preset.layout === 'boxer' && (fuelType === 'gasoline' || fuelType === 'nitro'),
      isDiesel: fuelType === 'diesel',
      isRotary: fuelType === 'rotary',
      isDragster: preset.id === 'top-fuel-dragster' || fuelType === 'nitro',
      resonanceHz: preset.exhaust.resonanceHz,
      bodyHz: preset.exhaust.bodyHz,
      rasp: preset.exhaust.rasp,
      rumble: preset.exhaust.rumble,
      intakeGain: preset.exhaust.intakeGain,
      overrunPop: preset.exhaust.overrunPop,
    });
  }

  public update(
    state: SimState,
    throttle: number,
    ignitionOn: boolean,
    inductionMode: ForcedInductionMode,
    popMode: ExhaustPopMode = 'mild'
  ): void {
    if (!this.workletNode || !this.isInitialized) return;

    this.workletNode.port.postMessage({
      type: 'state',
      rpm: state.rpm,
      load: state.engineLoad,
      throttle,
      revLimiter: state.revLimiterCut,
      overrun: state.overrun,
      ignitionOn,
      inductionMode,
      turboSpool: state.turboSpool,
      bovIntensity: state.bovIntensity,
      popModeGain: POP_MODE_GAINS[popMode],
      volume: this.muted ? 0 : this.volume,
    });
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02);
    }
  }

  public get active(): boolean {
    return this.isInitialized && this.ctx?.state === 'running';
  }

  public async resumeIfNeeded(): Promise<void> {
    if (!this.isInitialized && this.currentPreset) {
      await this.init(this.currentPreset);
      return;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  public dispose(): void {
    if (this.workletNode) {
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.ctx) {
      this.ctx.close();
      this.ctx = null;
    }
    this.isInitialized = false;
  }
}
