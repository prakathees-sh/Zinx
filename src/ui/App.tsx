import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { albums, playlists, recentlyPlayedIds, tracks } from '../library/mockData'
import type { MockAlbum } from '../library/mockData'
import type { Album, Track } from '../library/types'

type Page = 'Home' | 'Search' | 'Your Library'
type IconName = 'home' | 'search' | 'library' | 'plus' | 'heart' | 'chevron' | 'more' | 'back' | 'forward' | 'play' | 'pause' | 'shuffle' | 'previous' | 'next' | 'repeat' | 'volume' | 'queue' | 'close' | 'music' | 'clock' | 'disc'

function Icon({ name, size = 19 }: { name: IconName; size?: number }) {
  const path: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" /></>, search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></>, library: <><path d="M4 4v16M8 4v16M12 5l4 14M16 4l4 16" /></>, plus: <><path d="M12 5v14M5 12h14" /></>, heart: <><path d="M20.8 8.7c0 4.1-8.8 10-8.8 10s-8.8-5.9-8.8-10a4.7 4.7 0 0 1 8.8-2.3 4.7 4.7 0 0 1 8.8 2.3Z" /></>, chevron: <path d="m9 18 6-6-6-6" />, more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>, back: <path d="m15 18-6-6 6-6" />, forward: <path d="m9 18 6-6-6-6" />, play: <path d="m8 5 12 7-12 7z" fill="currentColor" stroke="none" />, pause: <path d="M8 5h3v14H8zM15 5h3v14h-3z" fill="currentColor" stroke="none" />, shuffle: <><path d="m17 3 4 4-4 4M3 17l5-5m4-4 5-5m0 14 4 4m-4-4 4-4M3 7h2a5 5 0 0 1 4 2l2 3a5 5 0 0 0 4 2h6" /></>, previous: <><path d="M6 5v14m12-14L8 12l10 7z" fill="currentColor" stroke="none" /></>, next: <><path d="M18 5v14M6 5l10 7-10 7z" fill="currentColor" stroke="none" /></>, repeat: <><path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3" /></>, volume: <><path d="M11 5 6 9H3v6h3l5 4zM15 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12" /></>, queue: <><path d="M4 6h12M4 11h12M4 16h7m4-2 5 3-5 3z" /></>, close: <path d="m6 6 12 12M18 6 6 18" />, music: <><path d="M9 18V5l12-2v13M9 18a3 3 0 1 1-3-3c1.7 0 3 1.3 3 3Zm12-2a3 3 0 1 1-3-3c1.7 0 3 1.3 3 3Z" /></>, clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>, disc: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2" /></>,
  }
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{path[name]}</svg>
}

export default function App() {
  const [page, setPage] = useState<Page>('Home')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [panelOpen, setPanelOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Track | null>(tracks[0])
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [volume, setVolume] = useState(68)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState<0 | 1 | 2>(0)
  const [libraryFilter, setLibraryFilter] = useState<'All' | 'Albums' | 'Playlists' | 'Artists'>('All')
  const [sort, setSort] = useState<'Recently added' | 'Alphabetical'>('Recently added')
  const [liked, setLiked] = useState<string[]>(['still-water-1'])
  const [playlistPage, setPlaylistPage] = useState<string | null>(null)
  const [recent, setRecent] = useState(recentlyPlayedIds)

  useEffect(() => {
    if (!playing || !selected) return
    const timer = window.setInterval(() => setProgress((value) => {
      if (value + 1 >= selected.durationMs / 1000) { setPlaying(false); return selected.durationMs / 1000 }
      return value + 1
    }), 1000)
    return () => window.clearInterval(timer)
  }, [playing, selected])

  const selectedAlbum = (selected?.album as MockAlbum | undefined) ?? albums[0]
  const appStyle = { '--accent': selectedAlbum.palette, '--accent-soft': `${selectedAlbum.palette}28` } as CSSProperties
  const currentPlaylist = playlists.find((item) => item.id === playlistPage)
  const searchResults = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return tracks.slice(0, 6)
    return tracks.filter((track) => `${track.title} ${track.artists.map((a) => a.name).join(' ')} ${track.album?.title ?? ''}`.toLowerCase().includes(term))
  }, [query])

  function playTrack(track: Track) {
    setSelected(track); setProgress(0); setPlaying(true); setRecent((ids) => [track.id, ...ids.filter((id) => id !== track.id)].slice(0, 6))
  }
  function stepTrack(direction: number) {
    const index = Math.max(0, tracks.findIndex((track) => track.id === selected?.id))
    const next = shuffle ? tracks[Math.floor(Math.random() * tracks.length)] : tracks[(index + direction + tracks.length) % tracks.length]
    if (next) playTrack(next)
  }
  function openPage(next: Page) { setPlaylistPage(null); setPage(next) }
  function pageTitle() { return currentPlaylist?.name ?? page }

  const visibleTracks = currentPlaylist ? tracks.filter((track) => currentPlaylist.trackIds.includes(track.id)) : page === 'Search' ? searchResults : tracks
  return <div className={`app-shell ${sidebarOpen ? '' : 'sidebar-collapsed'} ${panelOpen ? 'now-playing-open' : ''}`} style={appStyle}>
    <aside className="sidebar" aria-label="Main navigation">
      <div className="brand-row"><button className="wordmark" onClick={() => openPage('Home')}>ZINX<span>•</span></button><button className="icon-button collapse-button" aria-label="Collapse sidebar" onClick={() => setSidebarOpen(false)}><Icon name="library" /></button></div>
      <nav className="primary-nav" aria-label="Primary">
        <NavItem icon="home" label="Home" active={page === 'Home' && !currentPlaylist} onClick={() => openPage('Home')} />
        <NavItem icon="search" label="Search" active={page === 'Search'} onClick={() => openPage('Search')} />
        <NavItem icon="library" label="Your Library" active={page === 'Your Library' || Boolean(currentPlaylist)} onClick={() => openPage('Your Library')} />
      </nav>
      <div className="library-heading"><span className="eyebrow">Your collection</span><button className="icon-button small-button" aria-label="Create playlist" onClick={() => openPage('Your Library')}><Icon name="plus" size={17} /></button></div>
      <div className="playlist-list">{playlists.map((playlist, index) => <button className={`playlist-link ${playlistPage === playlist.id ? 'selected-playlist' : ''}`} key={playlist.id} onClick={() => { setPage('Your Library'); setPlaylistPage(playlist.id) }}><span className={`playlist-mark mark-${index + 1}`}>{playlist.name.slice(0, 1)}</span><span>{playlist.name}</span></button>)}</div>
      <div className="sidebar-footnote"><span className="status-dot" />Local library ready</div>
    </aside>

    <main className="main-area"><header className="topbar"><div className="history-controls">{!sidebarOpen && <button className="icon-button restore-sidebar" aria-label="Expand sidebar" onClick={() => setSidebarOpen(true)}><Icon name="library" /></button>}<button className="round-button" aria-label="Go back" onClick={() => openPage('Home')}><Icon name="back" size={18} /></button><button className="round-button" aria-label="Go forward" onClick={() => openPage('Search')}><Icon name="forward" size={18} /></button></div><div className="topbar-right"><span className="local-badge"><span />Local mode</span><button className="profile-button" aria-label="ZINX profile">Z</button></div></header>
      <div className="content-scroll">
        {page === 'Home' && !currentPlaylist && <><section className="welcome-block"><div className="welcome-copy"><p className="kicker">YOUR SOUND, YOUR SPACE</p><h1>Good evening</h1><p className="welcome-subtitle">A quieter place for all the things you listen to.</p></div><div className="welcome-art" aria-hidden="true"><div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" /><div className="art-core"><span>Z</span></div><div className="art-glint glint-one" /><div className="art-glint glint-two" /></div></section>
          <section className="quick-grid" aria-label="Your library shortcuts">{[['Liked tracks', `${liked.length} saved songs`, 'liked'], ['Recently played', 'Pick up where you left off', 'recent'], ['Made for you', 'A mix from your collection', 'mix']].map(([title, sub, kind]) => <button className={`quick-card quick-${kind}`} key={title} onClick={() => kind === 'liked' ? openPage('Your Library') : playTrack(tracks.find((t) => t.id === recent[0]) ?? tracks[0])}><span className="quick-art">{kind === 'liked' ? <Icon name="heart" size={21} /> : kind === 'recent' ? <Icon name="clock" size={21} /> : <span className="quick-spark">✳</span>}</span><span className="quick-copy"><strong>{title}</strong><small>{sub}</small></span><span className="quick-play"><Icon name="play" size={17} /></span></button>)}</section>
          <AlbumSection title="Recently played" subtitle="BACK IN YOUR ROTATION" items={recent.map((id) => tracks.find((track) => track.id === id)?.album).filter((album): album is NonNullable<typeof album> => Boolean(album)).filter((album, index, list) => list.findIndex((item) => item.id === album.id) === index)} onAlbum={(album) => { const track = tracks.find((item) => item.album?.id === album.id); if (track) playTrack(track) }} />
          <AlbumSection title="Made for your library" subtitle="A PLACE TO BEGIN" items={albums.slice(0, 4)} onAlbum={(album) => { const track = tracks.find((item) => item.album?.id === album.id); if (track) playTrack(track) }} />
          <section className="section-block"><div className="section-heading"><div><p className="kicker">YOUR MIXES</p><h2>Playlists</h2></div><button className="text-button" onClick={() => openPage('Your Library')}>See all <Icon name="chevron" size={15} /></button></div><div className="album-grid">{playlists.map((item, i) => <button className="album-card" key={item.id} onClick={() => { setPage('Your Library'); setPlaylistPage(item.id) }}><Cover album={albums[i]} /><strong>{item.name}</strong><small>{item.description}</small></button>)}</div></section>
        </>}
        {page === 'Search' && <><PageIntro kicker="FIND YOUR NEXT LISTEN" title="Search" subtitle="Explore songs and albums in your library." /><label className="search-box"><Icon name="search" size={20} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="What do you want to listen to?" /><kbd>⌘ K</kbd></label><section className="section-block results-block"><div className="section-heading"><div><p className="kicker">{query ? 'IN YOUR LIBRARY' : 'A FEW IDEAS'}</p><h2>{query ? `Results for “${query}”` : 'Popular right now'}</h2></div><span className="result-count">{searchResults.length} tracks</span></div>{searchResults.length ? <TrackTable items={searchResults} selected={selected?.id} onPlay={playTrack} /> : <EmptyState title="No matches yet" copy="Try another song, artist, or album." />}</section></>}
        {page === 'Your Library' && <><PageIntro kicker="KEPT CLOSE" title={pageTitle()} subtitle={currentPlaylist?.description ?? 'Your saved albums, artists, and playlists in one place.'} /><div className="library-toolbar"><div className="filter-chips">{(['All', 'Albums', 'Playlists', 'Artists'] as const).map((filter) => <button className={`chip ${libraryFilter === filter ? 'chip-active' : ''}`} key={filter} onClick={() => setLibraryFilter(filter)}>{filter}</button>)}</div><label className="sort-select"><span>Sort</span><select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}><option>Recently added</option><option>Alphabetical</option></select></label></div>{currentPlaylist ? <section className="section-block"><TrackTable items={visibleTracks} selected={selected?.id} onPlay={playTrack} /></section> : libraryFilter === 'Playlists' ? <div className="album-grid library-albums">{playlists.map((item, i) => <button className="album-card" key={item.id} onClick={() => setPlaylistPage(item.id)}><Cover album={albums[i]} /><strong>{item.name}</strong><small>Playlist · {item.trackIds.length} tracks</small></button>)}</div> : libraryFilter === 'Artists' ? <div className="album-grid library-albums">{albums.map((album) => <button className="album-card artist-card" key={album.id} onClick={() => { const track = tracks.find((item) => item.album?.id === album.id); if (track) playTrack(track) }}><span className="artist-avatar" style={{ '--cover': album.palette } as CSSProperties}>{album.artists[0].name[0]}</span><strong>{album.artists[0].name}</strong><small>Artist</small></button>)}</div> : <div className="album-grid library-albums">{(sort === 'Alphabetical' ? [...albums].sort((a, b) => a.title.localeCompare(b.title)) : albums).map((album) => <button className="album-card" key={album.id} onClick={() => { const track = tracks.find((item) => item.album?.id === album.id); if (track) playTrack(track) }}><Cover album={album} /><strong>{album.title}</strong><small>Album · {album.artists[0].name}</small></button>)}</div>}</>}
      </div>
    </main>

    {panelOpen && <aside className="now-playing-panel"><div className="panel-heading"><span className="eyebrow">Now playing</span><button className="icon-button" aria-label="Close now playing panel" onClick={() => setPanelOpen(false)}><Icon name="close" /></button></div>{selected ? <><div className="panel-art"><Cover album={selectedAlbum} large /></div><div className="panel-track"><div><h2>{selected.title}</h2><p>{selected.artists.map((a) => a.name).join(', ')}</p></div><button className={`icon-button ${liked.includes(selected.id) ? 'is-active' : ''}`} aria-label="Like track" onClick={() => setLiked((items) => items.includes(selected.id) ? items.filter((id) => id !== selected.id) : [...items, selected.id])}><Icon name="heart" /></button></div><div className="panel-album"><p className="kicker">FROM THE ALBUM</p><div className="panel-album-row"><Cover album={selectedAlbum} /><div><strong>{selectedAlbum.title}</strong><small>{selectedAlbum.releaseDate} · Album</small></div></div></div><div className="panel-message"><Icon name="music" size={18} /><span>Playing from your local collection</span></div></> : <EmptyState title="Nothing playing" copy="Choose a track to get started." />}</aside>}

    <footer className="playback-dock"><div className="track-summary">{selected ? <Cover album={selectedAlbum} mini /> : <div className="mini-art"><Icon name="music" size={19} /></div>}<div className="track-copy"><strong>{selected?.title ?? 'No track selected'}</strong><span>{selected?.artists.map((a) => a.name).join(', ') ?? 'Your music will show up here'}</span></div><button className={`icon-button save-button ${selected && liked.includes(selected.id) ? 'is-active' : ''}`} aria-label={selected && liked.includes(selected.id) ? 'Unlike track' : 'Like track'} onClick={() => selected && setLiked((items) => items.includes(selected.id) ? items.filter((id) => id !== selected.id) : [...items, selected.id])}><Icon name="heart" size={18} /></button></div>
      <div className="player-center"><div className="transport-controls"><button className={`icon-button subtle-control ${shuffle ? 'is-active' : ''}`} aria-label="Toggle shuffle" onClick={() => setShuffle((value) => !value)}><Icon name="shuffle" size={17} /></button><button className="icon-button subtle-control" aria-label="Previous track" onClick={() => stepTrack(-1)}><Icon name="previous" size={18} /></button><button className="play-button" aria-label={playing ? 'Pause' : 'Play'} onClick={() => selected && setPlaying((value) => !value)}><Icon name={playing ? 'pause' : 'play'} size={17} /></button><button className="icon-button subtle-control" aria-label="Next track" onClick={() => stepTrack(1)}><Icon name="next" size={18} /></button><button className={`icon-button subtle-control ${repeat ? 'is-active' : ''}`} aria-label={`Repeat ${['off', 'all', 'one'][repeat]}`} onClick={() => setRepeat((value) => (value + 1) % 3 as 0 | 1 | 2)}><Icon name="repeat" size={17} /><span className="repeat-mark">{repeat === 2 ? '1' : ''}</span></button></div><div className="timeline"><span>{formatTime(progress)}</span><input aria-label="Playback position" type="range" min="0" max={selected ? Math.max(1, selected.durationMs / 1000) : 100} value={progress} onChange={(event) => setProgress(Number(event.target.value))} style={{ '--range-progress': `${selected ? progress / (selected.durationMs / 1000) * 100 : 0}%` } as CSSProperties} /><span>{selected ? formatTime(Math.floor(selected.durationMs / 1000)) : '0:00'}</span></div></div>
      <div className="dock-tools"><button className={`icon-button subtle-control ${panelOpen ? 'is-active' : ''}`} aria-label={panelOpen ? 'Hide now playing panel' : 'Show now playing panel'} onClick={() => setPanelOpen((open) => !open)}><Icon name="queue" size={18} /></button><Icon name="volume" size={18} /><input className="volume-slider" aria-label="Volume" type="range" min="0" max="100" value={volume} onChange={(event) => setVolume(Number(event.target.value))} style={{ '--range-progress': `${volume}%` } as CSSProperties} /></div>
    </footer>
  </div>
}

function NavItem({ icon, label, active, onClick }: { icon: IconName; label: string; active: boolean; onClick: () => void }) { return <button className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}><Icon name={icon} /><span>{label}</span>{active && <span className="nav-indicator" />}</button> }
function PageIntro({ kicker, title, subtitle }: { kicker: string; title: string; subtitle: string }) { return <section className="page-intro"><p className="kicker">{kicker}</p><h1>{title}</h1><p>{subtitle}</p></section> }
function AlbumSection({ title, subtitle, items, onAlbum }: { title: string; subtitle: string; items: Album[]; onAlbum: (album: Album) => void }) { return <section className="section-block"><div className="section-heading"><div><p className="kicker">{subtitle}</p><h2>{title}</h2></div><button className="text-button">See all <Icon name="chevron" size={15} /></button></div><div className="album-grid">{items.slice(0, 6).map((raw) => { const album = raw as MockAlbum; return <button className="album-card" key={album.id} onClick={() => onAlbum(album)}><Cover album={album} /><strong>{album.title}</strong><small>{album.artists[0].name} · Album</small></button> })}</div></section> }
function Cover({ album, large = false, mini = false }: { album?: MockAlbum; large?: boolean; mini?: boolean }) { return <span className={`cover-art ${large ? 'cover-large' : ''} ${mini ? 'cover-mini' : ''}`} style={{ '--cover': album?.palette ?? '#66717f' } as CSSProperties}><span className="cover-orbit" /><span className="cover-core">{album?.title.slice(0, 1) ?? 'Z'}</span>{!mini && <span className="cover-stamp">ZINX · {album?.releaseDate ?? 'LOCAL'}</span>}</span> }
function TrackTable({ items, selected, onPlay }: { items: Track[]; selected?: string; onPlay: (track: Track) => void }) { return <div className="track-table"><div className="track-row table-head"><span>#</span><span>Title</span><span>Album</span><span><Icon name="clock" size={14} /></span></div>{items.map((track, index) => <button className={`track-row ${selected === track.id ? 'track-selected' : ''}`} key={track.id} onDoubleClick={() => onPlay(track)} onClick={() => onPlay(track)}><span className="track-number">{selected === track.id ? <span className="playing-bars"><i /><i /><i /></span> : String(index + 1).padStart(2, '0')}</span><span className="track-main"><Cover album={track.album as MockAlbum} mini /><span><strong>{track.title}</strong><small>{track.artists.map((a) => a.name).join(', ')}</small></span></span><span className="track-album-name">{track.album?.title}</span><span className="track-duration">{formatTime(Math.floor(track.durationMs / 1000))}</span></button>)}</div> }
function EmptyState({ title, copy }: { title: string; copy: string }) { return <div className="empty-state"><span><Icon name="disc" size={23} /></span><strong>{title}</strong><p>{copy}</p></div> }
function formatTime(seconds: number) { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` }
