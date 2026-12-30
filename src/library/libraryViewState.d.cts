import type { FolderAvailability } from './desktopBridge'

export type LibraryViewState = 'loading' | 'failed' | 'empty' | 'populated' | 'partial'
export type LibraryOperation = 'loading' | 'scanning' | 'rescanning-folder' | 'removing' | 'adding' | null

export interface LibraryMessage {
  kind: 'library-error' | 'playback-error' | 'library-notice'
  role: 'alert' | 'status'
  text: string
}

export function canStartLibraryOperation(pendingOperation: LibraryOperation): boolean
export function getLibraryOperationFeedback(pendingOperation: LibraryOperation): string | null
export function getLibraryMessages(messages: { libraryError?: string; playbackError?: string; notice?: string }): LibraryMessage[]

export function getLibraryViewState(
  loadState: 'loading' | 'loaded' | 'failed',
  trackCount: number,
  folderStatuses?: FolderAvailability[],
): LibraryViewState
