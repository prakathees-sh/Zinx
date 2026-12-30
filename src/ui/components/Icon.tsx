import type { ReactNode } from 'react'

export type IconName =
  | 'home'
  | 'search'
  | 'library'
  | 'plus'
  | 'heart'
  | 'chevron'
  | 'more'
  | 'back'
  | 'forward'
  | 'play'
  | 'pause'
  | 'shuffle'
  | 'previous'
  | 'next'
  | 'repeat'
  | 'volume'
  | 'queue'
  | 'close'
  | 'music'
  | 'clock'
  | 'disc'

export function Icon({ name, size = 19 }: { name: IconName; size?: number }) {
  const path: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></>,
    library: <><path d="M4 4v16M8 4v16M12 5l4 14M16 4l4 16" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    heart: <><path d="M20.8 8.7c0 4.1-8.8 10-8.8 10s-8.8-5.9-8.8-10a4.7 4.7 0 0 1 8.8-2.3 4.7 4.7 0 0 1 8.8 2.3Z" /></>,
    chevron: <path d="m9 18 6-6-6-6" />,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    back: <path d="m15 18-6-6 6-6" />,
    forward: <path d="m9 18 6-6-6-6" />,
    play: <path d="m8 5 12 7-12 7z" fill="currentColor" stroke="none" />,
    pause: <path d="M8 5h3v14H8zM15 5h3v14h-3z" fill="currentColor" stroke="none" />,
    shuffle: <><path d="m17 3 4 4-4 4M3 17l5-5m4-4 5-5m0 14 4 4m-4-4 4-4M3 7h2a5 5 0 0 1 4 2l2 3a5 5 0 0 0 4 2h6" /></>,
    previous: <><path d="M6 5v14m12-14L8 12l10 7z" fill="currentColor" stroke="none" /></>,
    next: <><path d="M18 5v14M6 5l10 7-10 7z" fill="currentColor" stroke="none" /></>,
    repeat: <><path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3" /></>,
    volume: <><path d="M11 5 6 9H3v6h3l5 4zM15 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12" /></>,
    queue: <><path d="M4 6h12M4 11h12M4 16h7m4-2 5 3-5 3z" /></>,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    music: <><path d="M9 18V5l12-2v13M9 18a3 3 0 1 1-3-3c1.7 0 3 1.3 3 3Zm12-2a3 3 0 1 1-3-3c1.7 0 3 1.3 3 3Z" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    disc: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2" /></>,
  }
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {path[name]}
    </svg>
  )
}
