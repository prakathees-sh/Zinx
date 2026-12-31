export type BuiltInThemeId = 'dark' | 'light'
export type ThemeMode = BuiltInThemeId | 'system'
export type AccentMode = 'artwork' | 'brand' | 'custom'
export type MotionMode = 'system' | 'on' | 'off'

export interface ThemeDefinition {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly colorScheme: 'dark' | 'light'
  readonly tokens: Readonly<Record<string, string>>
}

export interface AccentPreset {
  readonly id: string
  readonly name: string
  readonly color: string
}

export interface AppearancePreferences {
  themeId: string
  accentMode: AccentMode
  customAccent: string | null
  reduceMotion: MotionMode
  ambientGlow: boolean
}

export interface ResolvedTheme {
  themeId: string
  colorScheme: 'dark' | 'light'
  definition: ThemeDefinition
}

export interface ResolvedAccent {
  accent: string
  rawAccent: string
  source: 'custom' | 'artwork' | 'brand'
  soft: string
  edge: string
}

export interface ResolvedAppearance {
  preferences: AppearancePreferences
  themeId: string
  colorScheme: 'dark' | 'light'
  theme: ThemeDefinition
  accent: ResolvedAccent
  reduceMotion: MotionMode
  ambientGlow: boolean
  cssVariables: Record<string, string>
}

export const DEFAULT_THEME_ID: BuiltInThemeId
export const DEFAULT_BRAND_ACCENT: string
export const THEME_MODES: readonly ThemeMode[]
export const ACCENT_MODES: readonly AccentMode[]
export const MOTION_MODES: readonly MotionMode[]
export const ACCENT_PRESETS: readonly AccentPreset[]
export const DEFAULT_APPEARANCE_PREFERENCES: Readonly<AppearancePreferences>

export function isValidHexColor(value: unknown): boolean
export function normalizeHexColor(value: unknown): string | null
export function hexToRgba(hex: string, alpha: number): string
export function adaptAccentForColorScheme(hex: string, colorScheme?: 'dark' | 'light'): string
export function registerTheme(definition: {
  id: string
  name?: string
  description?: string
  colorScheme: 'dark' | 'light'
  tokens: Record<string, string>
}): ThemeDefinition
export function getThemeDefinition(themeId: string | null | undefined): ThemeDefinition
export function listThemes(): ThemeDefinition[]
export function sanitizeAppearancePreferences(raw: unknown): AppearancePreferences
export function validateAppearancePreferences(value: unknown): boolean
export function resolveTheme(input?: { themeId?: string; systemPrefersDark?: boolean }): ResolvedTheme
export function resolveAccent(input?: {
  accentMode?: AccentMode
  customAccent?: string | null
  artworkAccent?: string | null
  colorScheme?: 'dark' | 'light'
}): ResolvedAccent
export function resolveAppearance(input?: {
  preferences?: Partial<AppearancePreferences> | null
  artworkAccent?: string | null
  systemPrefersDark?: boolean
}): ResolvedAppearance
