export type EqualizerPresetId = 'flat' | 'bass-boost' | 'treble-boost' | 'vocal' | 'balanced' | 'custom'

export interface EqualizerBandDefinition {
  readonly index: number
  readonly frequency: number
  readonly label: string
  readonly type: 'lowshelf' | 'peaking' | 'highshelf'
}

export interface EqualizerPresetDefinition {
  readonly id: EqualizerPresetId
  readonly label: string
  readonly bands: readonly number[]
  readonly preampDb: number
}

export interface EqualizerConfig {
  enabled: boolean
  preset: EqualizerPresetId
  bands: number[]
  preampDb: number
  balance: number
}

export const EQUALIZER_BANDS: readonly EqualizerBandDefinition[]
export const EQUALIZER_PRESETS: readonly EqualizerPresetDefinition[]
export const MIN_BAND_DB: number
export const MAX_BAND_DB: number
export const MIN_PREAMP_DB: number
export const MAX_PREAMP_DB: number
export const MIN_BALANCE: number
export const MAX_BALANCE: number

export function clampBandGainDb(value: number, fallback?: number): number
export function clampPreampDb(value: number, fallback?: number): number
export function clampBalance(value: number, fallback?: number): number
export function createDefaultEqualizerConfig(): EqualizerConfig
export function getPresetById(presetId: string): EqualizerPresetDefinition | null
export function detectPreset(bands: readonly number[]): EqualizerPresetId
export function sanitizeEqualizerConfig(raw: unknown): EqualizerConfig
export function validateEqualizerConfig(value: unknown): value is EqualizerConfig
export function applyPreset(config: Partial<EqualizerConfig>, presetId: EqualizerPresetId): EqualizerConfig
export function updateBandGain(config: Partial<EqualizerConfig>, bandIndex: number, gainDb: number): EqualizerConfig
export function resetEqualizer(config?: Partial<EqualizerConfig>): EqualizerConfig
export function dbToLinearGain(db: number): number
