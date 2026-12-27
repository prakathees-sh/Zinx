import { useState, type ReactNode } from 'react'

type IconName = 'home' | 'search' | 'library' | 'plus' | 'heart' | 'chevron' | 'more' | 'back' | 'forward' | 'play' | 'shuffle' | 'previous' | 'next' | 'repeat' | 'volume' | 'queue' | 'device' | 'expand' | 'close' | 'music'

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></>,
    library: <><path d="M4 4v16M8 4v16M12 5l4 14M16 4l4 16" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    heart: <><path d="M20.8 8.7c0 4.1-8.8 10-8.8 10s-8.8-5.9-8.8-10a4.7 4.7 0 0 1 8.8-2.3 4.7 4.7 0 0 1 8.8 2.3Z" /></>,
    chevron: <><path d="m9 18 6-6-6-6" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    back: <><path d="m15 18-6-6 6-6" /></>,
    forward: <><path d="m9 18 6-6-6-6" /></>,
    play: <><path d="m8 5 12 7-12 7z" fill="currentColor" stroke="none" /></>,
    shuffle: <><path d="m17 3 4 4-4 4M3 17l5-5m4-4 5-5m0 14 4 4m-4-4 4-4M3 7h2a5 5 0 0 1 4 2l2 3a5 5 0 0 0 4 2h6" /></>,
    previous: <><path d="M6 5v14m12-14L8 12l10 7z" fill="currentColor" stroke="none" /></>,
    next: <><path d="M18 5v14M6 5l10 7-10 7z" fill="currentColor" stroke="none" /></>,
    repeat: <><path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3" /></>,
    volume: <><path d="M11 5 6 9H3v6h3l5 4zM15 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12" /></>,
    queue: <><path d="M4 6h12M4 11h12M4 16h7m4-2 5 3-5 3z" /></>,
    device: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8m-4-4v4" /></>,
    expand: <><path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    music: <><path d="M9 18V5l12-2v13M9 18a3 3 0 1 1-3-3c1.7 0 3 1.3 3 3Zm12-2a3 3 0 1 1-3-3c1.7 0 3 1.3 3 3Z" /></>,
  }
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}

const playlists = ['Late night focus', 'Soft edges', 'On repeat', 'Sunday morning', 'Instrumentals']

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false)
  const [activePage, setActivePage] = useState('Home')

  return (
    <div className={`app-shell ${sidebarOpen ? '' : 'sidebar-collapsed'} ${nowPlayingOpen ? 'now-playing-open' : ''}`}>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="brand-row">
          <a className="wordmark" href="#home" aria-label="ZINX home" onClick={() => setActivePage('Home')}>ZINX<span>•</span></a>
          <button className="icon-button collapse-button" aria-label="Collapse sidebar" onClick={() => setSidebarOpen(false)}><Icon name="library" /></button>
        </div>

        <nav className="primary-nav" aria-label="Primary">
          <NavItem icon="home" label="Home" active={activePage === 'Home'} onClick={() => setActivePage('Home')} />
          <NavItem icon="search" label="Search" active={activePage === 'Search'} onClick={() => setActivePage('Search')} />
          <NavItem icon="library" label="Your Library" active={activePage === 'Your Library'} onClick={() => setActivePage('Your Library')} />
        </nav>

        <div className="library-heading">
          <span className="eyebrow">Your collection</span>
          <button className="icon-button small-button" aria-label="Create playlist"><Icon name="plus" size={17} /></button>
        </div>
        <div className="playlist-list">
          {playlists.map((playlist, index) => (
            <button className="playlist-link" key={playlist} onClick={() => setActivePage(playlist)}>
              <span className={`playlist-mark mark-${index + 1}`}>{index === 2 ? <Icon name="heart" size={15} /> : <span>{playlist.charAt(0)}</span>}</span>
              <span>{playlist}</span>
            </button>
          ))}
        </div>
        <div className="sidebar-footnote"><span className="status-dot" />Local library ready</div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="history-controls">
            {!sidebarOpen && <button className="icon-button restore-sidebar" aria-label="Expand sidebar" onClick={() => setSidebarOpen(true)}><Icon name="library" /></button>}
            <button className="round-button" aria-label="Go back"><Icon name="back" size={18} /></button>
            <button className="round-button" aria-label="Go forward"><Icon name="forward" size={18} /></button>
          </div>
          <div className="topbar-right"><span className="local-badge"><span />Local mode</span><button className="profile-button" aria-label="Profile">A</button></div>
        </header>

        <div className="content-scroll">
          <section className="welcome-block">
            <div className="welcome-copy"><p className="kicker">YOUR SOUND, YOUR SPACE</p><h1>{activePage === 'Home' ? 'Good evening' : activePage}</h1><p className="welcome-subtitle">A quieter place for all the things you listen to.</p></div>
            <div className="welcome-art" aria-hidden="true"><div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" /><div className="art-core"><span>Z</span></div><div className="art-glint glint-one" /><div className="art-glint glint-two" /></div>
          </section>

          <section className="quick-grid" aria-label="Your library shortcuts">
            <QuickCard title="Liked tracks" subtitle="Your saved favorites" kind="liked" />
            <QuickCard title="Recently played" subtitle="Pick up where you left off" kind="recent" />
            <QuickCard title="Made for you" subtitle="A mix from your collection" kind="mix" />
          </section>

          <section className="section-block">
            <div className="section-heading"><div><p className="kicker">A PLACE TO BEGIN</p><h2>Made for your library</h2></div><button className="text-button">See all <Icon name="chevron" size={15} /></button></div>
            <div className="album-grid">
              <AlbumCard title="Your local files" caption="Music stored on this device" palette="local" icon="music" />
              <AlbumCard title="Liked tracks" caption="The songs you keep close" palette="liked" icon="heart" />
              <AlbumCard title="Recently played" caption="Your listening history" palette="recent" icon="repeat" />
              <AlbumCard title="New playlist" caption="A fresh place for music" palette="new" icon="plus" />
            </div>
          </section>

          <section className="tip-card"><span className="tip-icon"><Icon name="music" size={19} /></span><div><p className="kicker">A NOTE ABOUT ZINX</p><p>Your collection is ready when you are. Add local music in a future library update.</p></div><Icon name="chevron" size={17} /></section>
          <footer className="content-footer"><span>ZINX · YOUR MUSIC, IN ONE PLACE</span><span>Built for listening</span></footer>
        </div>
      </main>

      {nowPlayingOpen && <aside className="now-playing-panel"><div className="panel-heading"><span className="eyebrow">Now playing</span><button className="icon-button" aria-label="Close now playing panel" onClick={() => setNowPlayingOpen(false)}><Icon name="close" /></button></div><div className="panel-art"><div className="panel-art-ring"><span>Z</span></div></div><div className="panel-track"><div><h2>Nothing playing yet</h2><p>Choose something from your library to get started.</p></div><button className="icon-button" aria-label="More options"><Icon name="more" /></button></div><div className="panel-message"><Icon name="music" size={20} /><span>Your listening space is ready.</span></div></aside>}

      <footer className="playback-dock">
        <div className="track-summary"><div className="mini-art"><Icon name="music" size={19} /></div><div className="track-copy"><strong>No track selected</strong><span>Your music will show up here</span></div><button className="icon-button save-button" aria-label="Like track"><Icon name="heart" size={18} /></button></div>
        <div className="player-center"><div className="transport-controls"><button className="icon-button subtle-control" aria-label="Shuffle"><Icon name="shuffle" size={17} /></button><button className="icon-button subtle-control" aria-label="Previous track"><Icon name="previous" size={18} /></button><button className="play-button" aria-label="Play"><Icon name="play" size={18} /></button><button className="icon-button subtle-control" aria-label="Next track"><Icon name="next" size={18} /></button><button className="icon-button subtle-control" aria-label="Repeat"><Icon name="repeat" size={17} /></button></div><div className="timeline"><span>0:00</span><div className="progress-track"><div /></div><span>0:00</span></div></div>
        <div className="dock-tools"><button className={`icon-button subtle-control ${nowPlayingOpen ? 'is-active' : ''}`} aria-label={nowPlayingOpen ? 'Hide now playing panel' : 'Show now playing panel'} onClick={() => setNowPlayingOpen((open) => !open)}><Icon name="queue" size={18} /></button><button className="icon-button subtle-control" aria-label="Output device"><Icon name="device" size={18} /></button><Icon name="volume" size={18} /><div className="volume-track"><div /></div><button className="icon-button subtle-control expand-button" aria-label="Expand player"><Icon name="expand" size={17} /></button></div>
      </footer>
    </div>
  )
}

function NavItem({ icon, label, active, onClick }: { icon: IconName; label: string; active: boolean; onClick: () => void }) {
  return <button className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}><Icon name={icon} /><span>{label}</span>{active && <span className="nav-indicator" />}</button>
}

function QuickCard({ title, subtitle, kind }: { title: string; subtitle: string; kind: string }) {
  return <button className={`quick-card quick-${kind}`}><span className="quick-art">{kind === 'liked' ? <Icon name="heart" size={22} /> : kind === 'recent' ? <Icon name="repeat" size={22} /> : <span className="quick-spark">✳</span>}</span><span className="quick-copy"><strong>{title}</strong><small>{subtitle}</small></span><span className="quick-play"><Icon name="play" size={17} /></span></button>
}

function AlbumCard({ title, caption, palette, icon }: { title: string; caption: string; palette: string; icon: IconName }) {
  return <button className="album-card"><span className={`album-art palette-${palette}`}><span className="album-art-shape"><Icon name={icon} size={27} /></span><span className="album-art-label">ZINX</span><span className="album-play"><Icon name="play" size={18} /></span></span><strong>{title}</strong><small>{caption}</small></button>
}
