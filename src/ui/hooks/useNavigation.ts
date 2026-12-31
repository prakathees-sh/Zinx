import { useCallback, useEffect, useState } from 'react'
import {
  canGoBack,
  canGoForward,
  createNavigationHistory,
  getCurrentRoute,
  goBack,
  goForward,
  pushNavigation,
  reconcileNavigationRoute,
  replaceCurrentNavigation,
} from '../../library/libraryBrowse.cjs'
import type { LibraryFilter, NavigationHistory, NavigationRoute } from '../../library/libraryBrowse.cjs'
import type { Page } from '../types'

export function useNavigation(initialRoute?: NavigationRoute) {
  const [navHistory, setNavHistory] = useState<NavigationHistory>(() => createNavigationHistory(initialRoute ?? { page: 'Home' }))
  const [query, setQuery] = useState('')

  const currentRoute = getCurrentRoute(navHistory)
  const page: Page = currentRoute.page
  const libraryFilter: LibraryFilter = currentRoute.page === 'Your Library' ? currentRoute.filter : 'All'
  const currentDetail = currentRoute.page === 'Your Library' ? currentRoute.detail ?? null : null
  const playlistPage = currentDetail?.kind === 'playlist' ? currentDetail.key : null

  const applyRouteSideEffects = useCallback((route: NavigationRoute) => {
    if (route.page === 'Search') setQuery(route.query)
  }, [])

  const navigateTo = useCallback((route: NavigationRoute) => {
    setNavHistory((prev) => pushNavigation(prev, route))
    applyRouteSideEffects(route)
  }, [applyRouteSideEffects])

  const handleBack = useCallback(() => {
    setNavHistory((prev) => {
      const next = goBack(prev)
      if (next !== prev) applyRouteSideEffects(getCurrentRoute(next))
      return next
    })
  }, [applyRouteSideEffects])

  const handleForward = useCallback(() => {
    setNavHistory((prev) => {
      const next = goForward(prev)
      if (next !== prev) applyRouteSideEffects(getCurrentRoute(next))
      return next
    })
  }, [applyRouteSideEffects])

  const updateSearchQuery = useCallback((nextQuery: string) => {
    setQuery(nextQuery)
    setNavHistory((prev) => replaceCurrentNavigation(prev, { page: 'Search', query: nextQuery }))
  }, [])

  const openLibraryFilter = useCallback((filter: LibraryFilter) => {
    navigateTo({ page: 'Your Library', filter })
  }, [navigateTo])

  const openPlaylist = useCallback((playlistKey: string) => {
    navigateTo({ page: 'Your Library', filter: 'Playlists', detail: { kind: 'playlist', key: playlistKey } })
  }, [navigateTo])

  const openAlbum = useCallback((albumKey: string) => {
    navigateTo({ page: 'Your Library', filter: 'Albums', detail: { kind: 'album', key: albumKey } })
  }, [navigateTo])

  const openArtist = useCallback((artistKey: string) => {
    navigateTo({ page: 'Your Library', filter: 'Artists', detail: { kind: 'artist', key: artistKey } })
  }, [navigateTo])

  const openPage = useCallback((next: Page) => {
    if (next === 'Home') navigateTo({ page: 'Home' })
    else if (next === 'Search') navigateTo({ page: 'Search', query })
    else navigateTo({ page: 'Your Library', filter: libraryFilter })
  }, [libraryFilter, navigateTo, query])

  const useReconcileRoute = (available: { playlistKeys: Set<string>; albumKeys: Set<string>; artistKeys: Set<string> }) => {
    useEffect(() => {
      const reconciled = reconcileNavigationRoute(currentRoute, available)
      if (reconciled !== currentRoute) {
        setNavHistory((prev) => replaceCurrentNavigation(prev, reconciled))
      }
    }, [available, currentRoute])
  }

  return {
    currentRoute,
    page,
    libraryFilter,
    currentDetail,
    playlistPage,
    query,
    canBack: canGoBack(navHistory),
    canForward: canGoForward(navHistory),
    navigateTo,
    handleBack,
    handleForward,
    updateSearchQuery,
    openLibraryFilter,
    openPlaylist,
    openAlbum,
    openArtist,
    openPage,
    useReconcileRoute,
  }
}
