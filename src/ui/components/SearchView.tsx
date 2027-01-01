import type { RefObject } from 'react'
import { getSearchPresentation } from '../../library/searchExperience.cjs'
import type { LocalPlaylistRecord, Track } from '../../library/types'
import type { PlaybackContext } from '../../library/queue.cjs'
import { Icon } from './Icon'
import { LibraryStatePanel } from './LibraryStatePanel'
import { EmptyState, PageIntro } from './Primitives'
import { TrackTable } from './TrackTable'

export function SearchView({
  query,
  searchInputRef,
  searchResults,
  providerTracks = [],
  providerMessage = '',
  needsLibraryPanel,
  libraryViewState,
  libraryNotice,
  libraryError,
  pending,
  selectedTrackKey,
  playingTrackKey,
  likedKeySet,
  localPlaylists,
  onQueryChange,
  onRetry,
  onAddFolder,
  onPlayTrack,
  onQueue,
  onPlayNext,
  onToggleLike,
  onAddToPlaylist,
}: {
  query: string
  searchInputRef: RefObject<HTMLInputElement | null>
  searchResults: Track[]
  providerTracks?: Track[]
  providerMessage?: string
  needsLibraryPanel: boolean
  libraryViewState: 'loading' | 'failed' | 'empty' | 'populated' | 'partial'
  libraryNotice: string
  libraryError: string
  pending: boolean
  selectedTrackKey?: string
  playingTrackKey?: string
  likedKeySet: Set<string>
  localPlaylists?: LocalPlaylistRecord[]
  onQueryChange: (next: string) => void
  onRetry: () => void
  onAddFolder: () => void
  onPlayTrack: (track: Track, contextTracks: Track[], context: PlaybackContext) => void
  onQueue: (track: Track) => void
  onPlayNext?: (track: Track) => void
  onToggleLike: (track: Track) => void
  onAddToPlaylist?: (playlistId: string, track: Track) => void
}) {
  const searchPresentation = getSearchPresentation(query, searchResults.length)

  return (
    <>
      <PageIntro kicker="FIND YOUR NEXT LISTEN" title="Search" subtitle="Explore songs and albums in your library." />
      <div className="search-box">
        <Icon name="search" size={20} />
        <input
          ref={searchInputRef}
          id="library-search"
          aria-label="Search tracks, artists, and albums"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="What do you want to listen to?"
        />
        <kbd>⌘ K</kbd>
        {Boolean(query) && (
          <button
            className="search-clear"
            type="button"
            aria-label="Clear search"
            onClick={() => { onQueryChange(''); searchInputRef.current?.focus() }}
          >
            <Icon name="close" size={15} />
          </button>
        )}
      </div>
      <section className="section-block results-block">
        <div className="section-heading">
          <div>
            <p className="kicker">{query.trim() ? 'IN YOUR LIBRARY' : 'BROWSE YOUR LIBRARY'}</p>
            <h2>{searchPresentation.heading}</h2>
          </div>
          <span className="result-count">{searchPresentation.countLabel}</span>
        </div>
        {needsLibraryPanel ? (
          <LibraryStatePanel state={libraryViewState} notice={libraryNotice} error={libraryError} pending={pending} onRetry={onRetry} onAdd={onAddFolder} />
        ) : searchResults.length ? (
          <TrackTable
            items={searchResults}
            selected={selectedTrackKey}
            playing={playingTrackKey}
            onPlay={(track) => onPlayTrack(track, searchResults, { type: 'search', label: query.trim() ? `Search: ${query.trim()}` : 'Search results' })}
            onQueue={onQueue}
            onPlayNext={onPlayNext}
            likedKeys={likedKeySet}
            onToggleLike={onToggleLike}
            playlists={localPlaylists}
            onAddToPlaylist={onAddToPlaylist}
          />
        ) : (
          <EmptyState title={searchPresentation.emptyTitle} copy={searchPresentation.emptyCopy} />
        )}
      </section>
      {query.trim() && (providerTracks.length > 0 || providerMessage) && (
        <section className="section-block results-block" aria-label="Streaming provider results">
          <div className="section-heading">
            <div><p className="kicker">AUDIO SOURCES</p><h2>Streaming results</h2></div>
            <span className="result-count">{providerTracks.length} tracks</span>
          </div>
          {providerTracks.length ? (
            <TrackTable
              items={providerTracks}
              selected={selectedTrackKey}
              playing={playingTrackKey}
              onPlay={(track) => onPlayTrack(track, providerTracks, { type: 'search', label: `Provider search: ${query.trim()}` })}
              onQueue={onQueue}
              onPlayNext={onPlayNext}
              likedKeys={likedKeySet}
              onToggleLike={onToggleLike}
            />
          ) : <p className="muted-copy">{providerMessage || 'No provider results.'}</p>}
          {providerMessage && providerTracks.length > 0 && <p className="muted-copy">{providerMessage}</p>}
        </section>
      )}
    </>
  )
}
