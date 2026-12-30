import type { QualifiedAlbumEntry } from '../types'
import { Icon } from './Icon'
import { Cover } from './Primitives'

export function AlbumSection({
  title,
  subtitle,
  items,
  onAlbum,
  onSeeAll,
}: {
  title: string
  subtitle: string
  items: QualifiedAlbumEntry[]
  onAlbum: (entry: QualifiedAlbumEntry) => void
  onSeeAll?: () => void
}) {
  return (
    <section className="section-block">
      <div className="section-heading">
        <div>
          <p className="kicker">{subtitle}</p>
          <h2>{title}</h2>
        </div>
        {onSeeAll && (
          <button className="text-button" onClick={onSeeAll}>
            See all <Icon name="chevron" size={15} />
          </button>
        )}
      </div>
      <div className="album-grid">
        {items.slice(0, 6).map((entry) => (
          <button className="album-card" key={entry.key} onClick={() => onAlbum(entry)}>
            <Cover album={entry.album} />
            <strong>{entry.album.title}</strong>
            <small>{entry.album.artists[0].name} · Album</small>
          </button>
        ))}
      </div>
    </section>
  )
}
