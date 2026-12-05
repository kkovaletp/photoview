import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

interface ScrollPaginationArgs<D> {
  loading: boolean
  data: D | undefined
  fetchMore: (args: {
    variables: { offset: number }
  }) => Promise<{ data: D }>
  getItems: (data: D) => unknown[]
  pageSize?: number
  rootMargin?: string
  threshold?: number
  // A stable value that changes when the query's item set changes.
  paginationKey?: string
}

type ScrollPaginationResult = {
  finished: boolean
  loadingMore: boolean
  containerElem: (node: null | Element) => void
  scrollRootElem: (node: null | Element) => void
}

type PaginationState = {
  key: string
  finished: boolean
  loadingMore: boolean
}

type PaginationSession = {
  key: string
  inFlight: boolean
}

const useScrollPagination = <D>({
  loading,
  fetchMore,
  data,
  getItems,
  pageSize,
  rootMargin = '-100% 0px 0px 0px',
  threshold = 0,
  paginationKey = '',
}: ScrollPaginationArgs<D>): ScrollPaginationResult => {
  const observer = useRef<IntersectionObserver | null>(null)
  const observerElem = useRef<Element | null>(null)
  const observerRootElem = useRef<Element | null>(null)
  const session = useRef<PaginationSession | null>(null)

  const [paginationState, setPaginationState] = useState<PaginationState>(() => ({
    key: paginationKey,
    finished: false,
    loadingMore: false,
  }))

  // Do not use the previous query's state while the new key is being committed.
  const finished =
    paginationState.key === paginationKey && paginationState.finished
  const loadingMore =
    paginationState.key === paginationKey && paginationState.loadingMore

  const loadedItemCount = data === undefined ? undefined : getItems(data).length

  const paginationFinished =
    data !== undefined &&
    (finished ||
      loadedItemCount === 0 ||
      (pageSize !== undefined &&
        loadedItemCount !== undefined &&
        loadedItemCount < pageSize))

  useLayoutEffect(() => {
    const currentSession: PaginationSession = {
      key: paginationKey,
      inFlight: false,
    }
    session.current = currentSession

    setPaginationState(current =>
      current.key === paginationKey
        ? current
        : { key: paginationKey, finished: false, loadingMore: false }
    )

    return () => {
      if (session.current === currentSession) {
        session.current = null
      }

      observer.current?.disconnect()
      observer.current = null
    }
  }, [paginationKey])

  const reconfigureIntersectionObserver = useCallback(() => {
    observer.current?.disconnect()
    observer.current = null

    const currentSession = session.current
    if (
      !currentSession ||
      currentSession.key !== paginationKey ||
      paginationFinished
    ) {
      return
    }

    const options = {
      root: observerRootElem.current,
      rootMargin,
      threshold,
    }

    const nextObserver = new IntersectionObserver(entities => {
      if (
        observer.current !== nextObserver ||
        session.current !== currentSession ||
        currentSession.inFlight ||
        loading ||
        loadingMore ||
        !entities.some(entry => entry.isIntersecting)
      ) {
        return
      }

      const itemCount = data === undefined ? 0 : getItems(data).length
      currentSession.inFlight = true

      setPaginationState(current =>
        current.key === paginationKey
          ? { ...current, loadingMore: true }
          : current
      )

      const finishRequest = () => {
        if (session.current !== currentSession) return

        currentSession.inFlight = false
        setPaginationState(current =>
          current.key === paginationKey
            ? { ...current, loadingMore: false }
            : current
        )
      }

      try {
        void fetchMore({
          variables: { offset: itemCount },
        })
          .then(result => {
            if (session.current !== currentSession) return

            const newItemCount = getItems(result.data).length
            if (
              newItemCount === 0 ||
              (pageSize !== undefined && newItemCount < pageSize)
            ) {
              setPaginationState(current =>
                current.key === paginationKey
                  ? { ...current, finished: true }
                  : current
              )
            }
          })
          .catch(error => {
            if (session.current === currentSession) {
              console.error('Failed to load more items:', error)
            }
          })
          .finally(finishRequest)
      } catch (error) {
        if (session.current === currentSession) {
          console.error('Failed to load more items:', error)
        }
        finishRequest()
      }
    }, options)

    observer.current = nextObserver

    if (observerElem.current && !loading && !loadingMore) {
      nextObserver.observe(observerElem.current)
    }
  }, [
    loading,
    loadingMore,
    fetchMore,
    data,
    getItems,
    pageSize,
    paginationFinished,
    paginationKey,
    rootMargin,
    threshold,
  ])

  const containerElem = useCallback(
    (node: null | Element): void => {
      observerElem.current = node

      if (observer.current != null) {
        observer.current.disconnect()
      }

      if (node != null) {
        reconfigureIntersectionObserver()
      }
    },
    [reconfigureIntersectionObserver]
  )

  const scrollRootElem = useCallback(
    (node: null | Element): void => {
      observerRootElem.current = node

      if (observer.current != null) {
        observer.current.disconnect()
      }

      reconfigureIntersectionObserver()
    },
    [reconfigureIntersectionObserver]
  )

  useEffect(() => {
    if (!observer.current || !observerElem.current) return

    if (loading || loadingMore || paginationFinished) {
      observer.current.unobserve(observerElem.current)
    } else {
      observer.current.observe(observerElem.current)
    }
  }, [loading, loadingMore, paginationFinished])

  useEffect(() => {
    reconfigureIntersectionObserver()
  }, [reconfigureIntersectionObserver])

  useEffect(() => {
    if (loading && !loadingMore) {
      setPaginationState(current =>
        current.key === paginationKey && current.finished
          ? { ...current, finished: false }
          : current
      )
    }
  }, [loading, loadingMore, paginationKey])

  return {
    containerElem,
    scrollRootElem,
    finished: paginationFinished,
    loadingMore,
  }
}

export default useScrollPagination
