import type { Track } from './types'

export type SearchKeyAction = 'focus-search' | 'clear-query' | 'navigate-home' | 'none'

export interface SearchKeyInput {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
  isSearchPage: boolean
  query?: string
  targetIsEditable?: boolean
  targetIsSearchInput?: boolean
}

export interface SearchPresentation {
  heading: string
  countLabel: string
  emptyTitle: string
  emptyCopy: string
}

export function getSearchKeyAction(input: SearchKeyInput): SearchKeyAction
export function getSearchPresentation(query: string, resultCount: number): SearchPresentation
export function shouldActivateTrackClick(clickDetail: number): boolean
export function activateTrackClick(clickDetail: number, track: Track, onPlay: (track: Track) => void): boolean
