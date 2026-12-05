import { vi, describe, test, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import useScrollPagination from './useScrollPagination'

// ─── IntersectionObserver mock ────────────────────────────────────────────────

let originalIntersectionObserver: typeof globalThis.IntersectionObserver | undefined
let capturedCallback: IntersectionObserverCallback | null = null
let mockObserve: ReturnType<typeof vi.fn>
let mockUnobserve: ReturnType<typeof vi.fn>
let mockDisconnect: ReturnType<typeof vi.fn>

beforeAll(() => {
    originalIntersectionObserver = globalThis.IntersectionObserver
})

afterAll(() => {
    globalThis.IntersectionObserver = originalIntersectionObserver as typeof IntersectionObserver
})

beforeEach(() => {
    capturedCallback = null
    mockObserve = vi.fn()
    mockUnobserve = vi.fn()
    mockDisconnect = vi.fn()

    globalThis.IntersectionObserver = vi.fn(
        function (callback: IntersectionObserverCallback) {
            capturedCallback = callback
            return {
                observe: mockObserve,
                unobserve: mockUnobserve,
                disconnect: mockDisconnect,
                takeRecords: vi.fn(),
                root: null,
                rootMargin: '',
                thresholds: [],
            }
        },
    ) as unknown as typeof IntersectionObserver
})

afterEach(() => {
    vi.clearAllMocks()
})

// ─── Helpers ──────────────────────────────────────────────────────────────────

type SimpleData = { items: string[] }
const getItems = (data: SimpleData) => data.items

const makeResult = (items: string[]) => ({
    data: { items },
})

/**
 * Fire the IntersectionObserver callback with the supplied entries.
 * Callers wrap it in act and wait for async state updates when needed.
 */
const triggerIntersection = (entries: { isIntersecting: boolean }[]) => {
    capturedCallback?.(
        entries as unknown as IntersectionObserverEntry[],
        {} as IntersectionObserver,
    )
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('useScrollPagination', () => {
    // ── return value ────────────────────────────────────────────────────────────

    describe('initial return value', () => {
        test('returns finished=true when loaded data is empty', () => {
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: [] },
                    fetchMore: vi.fn(),
                    getItems,
                }),
            )

            expect(result.current.finished).toBe(true)
            expect(typeof result.current.containerElem).toBe('function')
        })

        test('returns finished=false when loaded data contains items', () => {
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a'] },
                    fetchMore: vi.fn(),
                    getItems,
                }),
            )

            expect(result.current.finished).toBe(false)
            expect(typeof result.current.containerElem).toBe('function')
        })

        test('returns finished=true when loaded item count is smaller than pageSize', () => {
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a', 'b'] },
                    fetchMore: vi.fn(),
                    getItems,
                    pageSize: 50,
                }),
            )

            expect(result.current.finished).toBe(true)
            expect(result.current.loadingMore).toBe(false)
            expect(typeof result.current.containerElem).toBe('function')
        })

        test('returns finished=false when loaded item count reaches pageSize', () => {
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a', 'b'] },
                    fetchMore: vi.fn(),
                    getItems,
                    pageSize: 2,
                }),
            )

            expect(result.current.finished).toBe(false)
            expect(result.current.loadingMore).toBe(false)
            expect(typeof result.current.containerElem).toBe('function')
        })
    })

    // ── observer lifecycle ───────────────────────────────────────────────────────

    describe('observer lifecycle via containerElem', () => {
        test('creates IntersectionObserver and observes the element when not loading', () => {
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a'] },
                    fetchMore: vi.fn(),
                    getItems,
                }),
            )
            const elem = document.createElement('div')

            act(() => {
                result.current.containerElem(elem)
            })

            expect(globalThis.IntersectionObserver).toHaveBeenCalled()
            expect(mockObserve).toHaveBeenCalledWith(elem)
        })

        test('creates IntersectionObserver but does NOT observe the element when loading is true', () => {
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: true,
                    data: { items: [] },
                    fetchMore: vi.fn(),
                    getItems,
                }),
            )
            const elem = document.createElement('div')

            act(() => {
                result.current.containerElem(elem)
            })

            expect(mockObserve).not.toHaveBeenCalled()
        })

        test('disconnects the observer when containerElem is called with null', () => {
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a'] },
                    fetchMore: vi.fn(),
                    getItems,
                }),
            )
            const elem = document.createElement('div')
            act(() => {
                result.current.containerElem(elem)
            })

            act(() => {
                result.current.containerElem(null)
            })

            expect(mockDisconnect).toHaveBeenCalled()
        })

        test('disconnects the previous observer when reassigned to a new element', () => {
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a'] },
                    fetchMore: vi.fn(),
                    getItems,
                }),
            )
            const elem1 = document.createElement('div')
            const elem2 = document.createElement('div')

            act(() => {
                result.current.containerElem(elem1)
            })
            const disconnectCountAfterFirstAssign = mockDisconnect.mock.calls.length

            act(() => {
                result.current.containerElem(elem2)
            })

            expect(mockDisconnect.mock.calls.length).toBeGreaterThan(disconnectCountAfterFirstAssign)
            expect(mockObserve).toHaveBeenCalledWith(elem2)
        })

        test('does not observe the element when loaded data is empty', () => {
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: [] },
                    fetchMore: vi.fn(),
                    getItems,
                })
            )

            act(() => {
                result.current.containerElem(document.createElement('div'))
            })

            expect(mockObserve).not.toHaveBeenCalled()
        })
    })

    // ── intersection callback behaviour ─────────────────────────────────────────

    describe('IntersectionObserver callback - fetchMore triggering', () => {
        test('calls fetchMore with offset equal to data item count when an entry is intersecting', async () => {
            const fetchMore = vi.fn().mockResolvedValue(makeResult(['d']))
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a', 'b', 'c'] },
                    fetchMore,
                    getItems,
                }),
            )
            act(() => {
                result.current.containerElem(document.createElement('div'))
            })

            await act(async () => {
                triggerIntersection([{ isIntersecting: true }])
            })

            expect(fetchMore).toHaveBeenCalledWith({ variables: { offset: 3 } })
        })

        test('uses offset 0 when data is undefined', async () => {
            const fetchMore = vi.fn().mockResolvedValue(makeResult([]))
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: undefined,
                    fetchMore,
                    getItems,
                }),
            )
            act(() => {
                result.current.containerElem(document.createElement('div'))
            })

            await act(async () => {
                triggerIntersection([{ isIntersecting: true }])
            })

            expect(fetchMore).toHaveBeenCalledWith({ variables: { offset: 0 } })
        })

        test('does NOT call fetchMore when no entry is intersecting', () => {
            const fetchMore = vi.fn()
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a'] },
                    fetchMore,
                    getItems,
                }),
            )
            act(() => {
                result.current.containerElem(document.createElement('div'))
            })

            act(() => {
                triggerIntersection([{ isIntersecting: false }])
            })

            expect(fetchMore).not.toHaveBeenCalled()
        })

        test('calls fetchMore when at least one of multiple entries is intersecting', async () => {
            const fetchMore = vi.fn().mockResolvedValue(makeResult(['b']))
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a'] },
                    fetchMore,
                    getItems,
                }),
            )
            act(() => {
                result.current.containerElem(document.createElement('div'))
            })

            await act(async () => {
                triggerIntersection([{ isIntersecting: false }, { isIntersecting: true }])
            })

            expect(fetchMore).toHaveBeenCalledOnce()
        })

        test('does NOT call fetchMore when all entries are not intersecting (multiple entries)', () => {
            const fetchMore = vi.fn()
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a'] },
                    fetchMore,
                    getItems,
                }),
            )
            act(() => {
                result.current.containerElem(document.createElement('div'))
            })

            act(() => {
                triggerIntersection([{ isIntersecting: false }, { isIntersecting: false }])
            })

            expect(fetchMore).not.toHaveBeenCalled()
        })

        test('sets loadingMore while fetchMore is in progress', async () => {
            let resolveFetchMore: (value: ReturnType<typeof makeResult>) => void

            const fetchMore = vi.fn(
                () =>
                    new Promise<ReturnType<typeof makeResult>>(resolve => {
                        resolveFetchMore = resolve
                    }),
            )

            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a', 'b'] },
                    fetchMore,
                    getItems,
                    pageSize: 2,
                }),
            )

            act(() => {
                result.current.containerElem(document.createElement('div'))
            })

            act(() => {
                triggerIntersection([{ isIntersecting: true }])
            })

            expect(result.current.loadingMore).toBe(true)

            await act(async () => {
                resolveFetchMore!(makeResult([]))
            })

            await waitFor(() => {
                expect(result.current.loadingMore).toBe(false)
                expect(result.current.finished).toBe(true)
            })
        })

        test('marks pagination as finished when fetchMore returns fewer items than pageSize', async () => {
            const fetchMore = vi.fn().mockResolvedValue(makeResult(['c']))

            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a', 'b'] },
                    fetchMore,
                    getItems,
                    pageSize: 2,
                }),
            )

            act(() => {
                result.current.containerElem(document.createElement('div'))
            })

            await act(async () => {
                triggerIntersection([{ isIntersecting: true }])
            })

            expect(fetchMore).toHaveBeenCalledWith({ variables: { offset: 2 } })

            await waitFor(() => {
                expect(result.current.finished).toBe(true)
            })
        })
    })

    // ── finished flag ────────────────────────────────────────────────────────────

    describe('finished flag', () => {
        test('keeps finished=false when fetchMore resolves with one or more new items', async () => {
            const fetchMore = vi.fn().mockResolvedValue(makeResult(['b']))
            const { result } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a'] },
                    fetchMore,
                    getItems,
                }),
            )
            act(() => {
                result.current.containerElem(document.createElement('div'))
            })

            await act(async () => {
                triggerIntersection([{ isIntersecting: true }])
            })

            await waitFor(() => expect(fetchMore).toHaveBeenCalled())
            expect(result.current.finished).toBe(false)
        })
    })

    // ── loading state transitions ────────────────────────────────────────────────

    describe('loading state transitions', () => {
        test('unobserves the element when loading changes from false to true', () => {
            const elem = document.createElement('div')
            const { result, rerender } = renderHook(
                (props: { loading: boolean }) =>
                    useScrollPagination({
                        loading: props.loading,
                        data: { items: ['a'] },
                        fetchMore: vi.fn(),
                        getItems,
                    }),
                { initialProps: { loading: false } },
            )
            act(() => {
                result.current.containerElem(elem)
            })
            mockUnobserve.mockClear()

            rerender({ loading: true })

            expect(mockUnobserve).toHaveBeenCalledWith(elem)
        })

        test('re-observes the element when loading changes from true to false', () => {
            const elem = document.createElement('div')
            const { result, rerender } = renderHook(
                (props: { loading: boolean }) =>
                    useScrollPagination({
                        loading: props.loading,
                        data: { items: ['a'] },
                        fetchMore: vi.fn(),
                        getItems,
                    }),
                { initialProps: { loading: true } },
            )
            act(() => {
                result.current.containerElem(elem)
            })
            mockObserve.mockClear()

            rerender({ loading: false })

            expect(mockObserve).toHaveBeenCalledWith(elem)
        })
    })

    // ── data changes ─────────────────────────────────────────────────────────────

    describe('top-level query/refetch changes', () => {
        test('resets finished to false when a new top-level load starts', async () => {
            const elem = document.createElement('div')
            const fetchMore = vi.fn().mockResolvedValue(makeResult([]))

            const { result, rerender } = renderHook(
                (props: { loading: boolean; data: SimpleData }) =>
                    useScrollPagination({
                        loading: props.loading,
                        data: props.data,
                        fetchMore,
                        getItems,
                    }),
                {
                    initialProps: {
                        loading: false,
                        data: { items: ['a'] },
                    },
                },
            )

            act(() => {
                result.current.containerElem(elem)
            })

            await act(async () => {
                triggerIntersection([{ isIntersecting: true }])
            })

            await waitFor(() => {
                expect(result.current.finished).toBe(true)
            })

            rerender({
                loading: true,
                data: { items: ['a'] },
            })

            await waitFor(() => {
                expect(result.current.finished).toBe(false)
            })

            rerender({
                loading: false,
                data: { items: ['a', 'b'] },
            })

            expect(result.current.finished).toBe(false)
        })
    })

    describe('pagination query identity', () => {
        test('resumes pagination for a cached query without a loading transition', async () => {
            const elem = document.createElement('div')
            const fetchMore = vi
                .fn()
                .mockResolvedValueOnce(makeResult([]))
                .mockResolvedValueOnce(makeResult(['b3', 'b4']))

            const { result, rerender } = renderHook(
                (props: { key: string; data: SimpleData }) =>
                    useScrollPagination({
                        loading: false,
                        data: props.data,
                        fetchMore,
                        getItems,
                        pageSize: 2,
                        paginationKey: props.key,
                    }),
                {
                    initialProps: {
                        key: 'date-a',
                        data: { items: ['a1', 'a2'] },
                    },
                },
            )

            act(() => {
                result.current.containerElem(elem)
            })
            await act(async () => {
                triggerIntersection([{ isIntersecting: true }])
            })
            await waitFor(() => expect(result.current.finished).toBe(true))

            // A data update for the same query must not reset finished.
            rerender({
                key: 'date-a',
                data: { items: ['a1', 'a2', 'a3'] },
            })
            expect(result.current.finished).toBe(true)

            mockObserve.mockClear()
            rerender({
                key: 'date-b',
                data: { items: ['b1', 'b2'] },
            })

            expect(result.current.finished).toBe(false)
            expect(mockObserve).toHaveBeenCalledWith(elem)

            await act(async () => {
                triggerIntersection([{ isIntersecting: true }])
            })
            expect(fetchMore).toHaveBeenNthCalledWith(2, {
                variables: { offset: 2 },
            })
        })

        test('a short cached list remains finished after the key changes', async () => {
            const fetchMore = vi.fn().mockResolvedValue(makeResult([]))

            const { result, rerender } = renderHook(
                (props: { key: string; data: SimpleData }) =>
                    useScrollPagination({
                        loading: false,
                        data: props.data,
                        fetchMore,
                        getItems,
                        pageSize: 2,
                        paginationKey: props.key,
                    }),
                {
                    initialProps: {
                        key: 'a',
                        data: { items: ['a1', 'a2'] },
                    },
                },
            )

            act(() => {
                result.current.containerElem(document.createElement('div'))
            })
            await act(async () => {
                triggerIntersection([{ isIntersecting: true }])
            })
            await waitFor(() => expect(result.current.finished).toBe(true))

            rerender({ key: 'b', data: { items: ['b1'] } })
            expect(result.current.finished).toBe(true)
        })

        test('ignores late requests after an A-to-B-to-A switch', async () => {
            const resolvers: Array<
                (value: ReturnType<typeof makeResult>) => void
            > = []
            const fetchMore = vi.fn(
                () =>
                    new Promise<ReturnType<typeof makeResult>>(resolve => {
                        resolvers.push(resolve)
                    }),
            )

            const { result, rerender } = renderHook(
                (props: { key: string; data: SimpleData }) =>
                    useScrollPagination({
                        loading: false,
                        data: props.data,
                        fetchMore,
                        getItems,
                        pageSize: 2,
                        paginationKey: props.key,
                    }),
                {
                    initialProps: {
                        key: 'a',
                        data: { items: ['a1', 'a2'] },
                    },
                },
            )

            act(() => {
                result.current.containerElem(document.createElement('div'))
                triggerIntersection([{ isIntersecting: true }])
                // A second callback before a render must not start another request.
                triggerIntersection([{ isIntersecting: true }])
            })
            expect(fetchMore).toHaveBeenCalledTimes(1)

            rerender({ key: 'b', data: { items: ['b1', 'b2'] } })
            act(() => {
                triggerIntersection([{ isIntersecting: true }])
            })
            expect(fetchMore).toHaveBeenCalledTimes(2)

            rerender({ key: 'a', data: { items: ['a1', 'a2'] } })
            act(() => {
                triggerIntersection([{ isIntersecting: true }])
            })
            expect(fetchMore).toHaveBeenCalledTimes(3)
            expect(result.current.loadingMore).toBe(true)

            await act(async () => {
                resolvers[0](makeResult([]))
                resolvers[1](makeResult([]))
            })
            expect(result.current.loadingMore).toBe(true)
            expect(result.current.finished).toBe(false)

            await act(async () => {
                resolvers[2](makeResult([]))
            })
            await waitFor(() => {
                expect(result.current.loadingMore).toBe(false)
                expect(result.current.finished).toBe(true)
            })
        })
    })

    test('does not restore finished state after an A-to-B-to-A switch', async () => {
        const fetchMore = vi.fn().mockResolvedValue(makeResult([]))
        const data = { items: ['1', '2'] }

        const { result, rerender } = renderHook(
            (props: { key: string }) =>
                useScrollPagination({
                    loading: false,
                    data,
                    fetchMore,
                    getItems,
                    pageSize: 2,
                    paginationKey: props.key,
                }),
            { initialProps: { key: 'a' } },
        )

        act(() => {
            result.current.containerElem(document.createElement('div'))
        })
        await act(async () => {
            triggerIntersection([{ isIntersecting: true }])
        })
        await waitFor(() => expect(result.current.finished).toBe(true))

        // Do not start a request for B before switching back.
        rerender({ key: 'b' })
        expect(result.current.finished).toBe(false)

        rerender({ key: 'a' })
        expect(result.current.finished).toBe(false)

        await act(async () => {
            triggerIntersection([{ isIntersecting: true }])
        })
        expect(fetchMore).toHaveBeenCalledTimes(2)
    })

    test('tracks a request started after the pagination key changes', async () => {
        let resolveFetchMore!: (value: ReturnType<typeof makeResult>) => void
        const fetchMore = vi.fn(
            () =>
                new Promise<ReturnType<typeof makeResult>>(resolve => {
                    resolveFetchMore = resolve
                }),
        )

        const { result, rerender } = renderHook(
            (props: { key: string }) =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['1', '2'] },
                    fetchMore,
                    getItems,
                    pageSize: 2,
                    paginationKey: props.key,
                }),
            { initialProps: { key: 'a' } },
        )

        act(() => {
            result.current.containerElem(document.createElement('div'))
        })
        rerender({ key: 'b' })

        act(() => {
            triggerIntersection([{ isIntersecting: true }])
        })
        expect(fetchMore).toHaveBeenCalledTimes(1)
        expect(result.current.loadingMore).toBe(true)

        await act(async () => {
            resolveFetchMore(makeResult([]))
        })
        await waitFor(() => {
            expect(result.current.loadingMore).toBe(false)
            expect(result.current.finished).toBe(true)
        })
    })

    test('resets finished after an in-flight request ends during a top-level load', async () => {
        let resolveFetchMore!: (value: ReturnType<typeof makeResult>) => void
        const fetchMore = vi.fn(
            () =>
                new Promise<ReturnType<typeof makeResult>>(resolve => {
                    resolveFetchMore = resolve
                }),
        )

        const { result, rerender } = renderHook(
            (props: { loading: boolean }) =>
                useScrollPagination({
                    loading: props.loading,
                    data: { items: ['1', '2'] },
                    fetchMore,
                    getItems,
                    pageSize: 2,
                }),
            { initialProps: { loading: false } },
        )

        act(() => {
            result.current.containerElem(document.createElement('div'))
        })
        act(() => {
            triggerIntersection([{ isIntersecting: true }])
        })
        expect(result.current.loadingMore).toBe(true)

        rerender({ loading: true })
        expect(result.current.loadingMore).toBe(true)

        await act(async () => {
            resolveFetchMore(makeResult([]))
        })
        await waitFor(() => {
            expect(result.current.loadingMore).toBe(false)
            expect(result.current.finished).toBe(false)
        })

        rerender({ loading: false })
        expect(result.current.finished).toBe(false)
    })

    test.each(['synchronous', 'rejected', 'result processing'] as const)(
        'clears loading and allows retry after a %s failure',
        async failureMode => {
            const error = new Error('pagination failed')
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { })
            const fetchMore = vi.fn<() => Promise<ReturnType<typeof makeResult>>>()

            fetchMore.mockImplementationOnce(() => {
                if (failureMode === 'synchronous') throw error
                if (failureMode === 'rejected') return Promise.reject(error)
                return Promise.resolve(makeResult(['bad-result']))
            })
            fetchMore.mockResolvedValueOnce(makeResult([]))

            const checkedGetItems = (data: SimpleData) => {
                if (data.items[0] === 'bad-result') throw error
                return data.items
            }

            const { result, unmount } = renderHook(() =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a', 'b'] },
                    fetchMore,
                    getItems: checkedGetItems,
                    pageSize: 2,
                }),
            )

            try {
                act(() => {
                    result.current.containerElem(document.createElement('div'))
                })

                await act(async () => {
                    triggerIntersection([{ isIntersecting: true }])
                })

                await waitFor(() => {
                    expect(errorSpy).toHaveBeenCalledTimes(1)
                    expect(errorSpy).toHaveBeenCalledWith(
                        'Failed to load more items:',
                        error,
                    )
                    expect(result.current.loadingMore).toBe(false)
                    expect(result.current.finished).toBe(false)
                })

                await act(async () => {
                    triggerIntersection([{ isIntersecting: true }])
                })

                await waitFor(() => {
                    expect(fetchMore).toHaveBeenCalledTimes(2)
                    expect(result.current.loadingMore).toBe(false)
                    expect(result.current.finished).toBe(true)
                })
            } finally {
                unmount()
                errorSpy.mockRestore()
            }
        },
    )

    test('ignores a rejected request after an A-to-B-to-A switch', async () => {
        const error = new Error('old request failed')
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { })
        let rejectOld!: (reason: Error) => void
        let resolveCurrent!: (value: ReturnType<typeof makeResult>) => void

        const fetchMore = vi
            .fn<() => Promise<ReturnType<typeof makeResult>>>()
            .mockImplementationOnce(
                () =>
                    new Promise((_, reject) => {
                        rejectOld = reject
                    }),
            )
            .mockImplementationOnce(
                () =>
                    new Promise(resolve => {
                        resolveCurrent = resolve
                    }),
            )

        const data = { items: ['a', 'b'] }
        const { result, rerender, unmount } = renderHook(
            (props: { key: string }) =>
                useScrollPagination({
                    loading: false,
                    data,
                    fetchMore,
                    getItems,
                    pageSize: 2,
                    paginationKey: props.key,
                }),
            { initialProps: { key: 'a' } },
        )

        try {
            act(() => {
                result.current.containerElem(document.createElement('div'))
                triggerIntersection([{ isIntersecting: true }])
            })
            expect(fetchMore).toHaveBeenCalledTimes(1)

            rerender({ key: 'b' })
            rerender({ key: 'a' })

            act(() => {
                triggerIntersection([{ isIntersecting: true }])
            })
            expect(fetchMore).toHaveBeenCalledTimes(2)
            expect(result.current.loadingMore).toBe(true)

            await act(async () => {
                rejectOld(error)
            })

            expect(errorSpy).not.toHaveBeenCalled()
            expect(result.current.loadingMore).toBe(true)
            expect(result.current.finished).toBe(false)

            await act(async () => {
                resolveCurrent(makeResult([]))
            })

            await waitFor(() => {
                expect(result.current.loadingMore).toBe(false)
                expect(result.current.finished).toBe(true)
            })
        } finally {
            unmount()
            errorSpy.mockRestore()
        }
    })

    test('ignores a rejected request after unmount', async () => {
        const error = new Error('request failed after unmount')
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { })
        let rejectRequest!: (reason: Error) => void

        const fetchMore = vi.fn(
            () =>
                new Promise<ReturnType<typeof makeResult>>((_, reject) => {
                    rejectRequest = reject
                }),
        )

        const { result, unmount } = renderHook(() =>
            useScrollPagination({
                loading: false,
                data: { items: ['a', 'b'] },
                fetchMore,
                getItems,
                pageSize: 2,
            }),
        )

        try {
            act(() => {
                result.current.containerElem(document.createElement('div'))
                triggerIntersection([{ isIntersecting: true }])
            })
            expect(fetchMore).toHaveBeenCalledTimes(1)

            unmount()

            await act(async () => {
                rejectRequest(error)
            })

            expect(errorSpy).not.toHaveBeenCalled()
        } finally {
            unmount()
            errorSpy.mockRestore()
        }
    })
})
