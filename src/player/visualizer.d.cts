export type VisualizerMode = 'spectrum-bars' | 'waveform' | 'frequency-spectrum' | 'minimal'

export interface VisualizerModeDefinition {
  readonly id: VisualizerMode
  readonly label: string
}

export interface VisualizerConfig {
  enabled: boolean
  mode: VisualizerMode
  intensity: number
}

export const VISUALIZER_MODES: readonly VisualizerModeDefinition[]
export const MIN_INTENSITY: number
export const MAX_INTENSITY: number
export const DEFAULT_INTENSITY: number
export const DEFAULT_FFT_SIZE: number
export const DEFAULT_TARGET_FPS: number

export function clampIntensity(value: number, fallback?: number): number
export function createDefaultVisualizerConfig(): VisualizerConfig
export function validateVisualizerConfig(value: unknown): value is VisualizerConfig
export function sanitizeVisualizerConfig(raw: unknown): VisualizerConfig
export function sampleSpectrumBars(
  frequencyData: Uint8Array | null,
  barCount: number,
  intensity?: number,
  target?: Float32Array | null,
): Float32Array
export function computeAverageEnergy(frequencyData: Uint8Array | null, intensity?: number): number
