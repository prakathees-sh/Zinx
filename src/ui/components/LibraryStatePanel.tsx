import { EmptyState } from './Primitives'

export function LibraryStatePanel({
  state,
  notice,
  error,
  pending,
  onRetry,
  onAdd,
}: {
  state: 'loading' | 'failed' | 'empty' | 'populated' | 'partial'
  notice: string
  error: string
  pending: boolean
  onRetry: () => void
  onAdd: () => void
}) {
  if (state === 'loading') return <EmptyState title="Loading your library" copy="Checking the folders you selected." />
  if (state === 'failed') {
    return (
      <EmptyState
        title="Your library could not be loaded"
        copy={error || 'Try loading your library again, or add a music folder.'}
        actionLabel="Retry"
        onAction={onRetry}
        secondaryActionLabel="Add Music Folder"
        onSecondaryAction={onAdd}
        disabled={pending}
      />
    )
  }
  if (state === 'partial') {
    return (
      <EmptyState
        title="Some folders are unavailable"
        copy={notice || 'Check folder access or connect the missing storage, then rescan.'}
        actionLabel="Add Music Folder"
        onAction={onAdd}
        disabled={pending}
      />
    )
  }
  if (state === 'empty') {
    return (
      <EmptyState
        title="Your library is empty"
        copy={notice || 'Add a folder that contains supported audio files to get started.'}
        actionLabel="Add Music Folder"
        onAction={onAdd}
        disabled={pending}
      />
    )
  }
  return null
}
