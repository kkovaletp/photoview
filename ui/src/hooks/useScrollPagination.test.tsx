import { vi, describe, test, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { ApolloClient, ApolloLink, gql } from '@apollo/client'
import { ApolloProvider, useQuery } from '@apollo/client/react'
import { Observable, type Subscriber } from 'rxjs'
import type { ReactNode } from 'react'
import useScrollPagination from './useScrollPagination'
import {
    createMemoryCache,
    notificationLink,
    paginationCancellationLink,
} from '../apolloClient'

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

            expect(fetchMore).toHaveBeenCalledWith(
                expect.objectContaining({ variables: { offset: 3 } }),
            )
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

            expect(fetchMore).toHaveBeenCalledWith(
                expect.objectContaining({ variables: { offset: 0 } }),
            )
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

            expect(fetchMore).toHaveBeenCalledWith(
                expect.objectContaining({ variables: { offset: 2 } }),
            )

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
            expect(fetchMore).toHaveBeenNthCalledWith(2,
                expect.objectContaining({ variables: { offset: 2 } }),
            )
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

    test('aborts the old session on a key change and the current session on unmount', () => {
        const signals: AbortSignal[] = []
        const fetchMore = vi.fn((args: {
            variables: { offset: number }
            context: {
                queryDeduplication: false
                scrollPaginationSignal: AbortSignal
            }
        }) => {
            expect(args.context.queryDeduplication).toBe(false)
            signals.push(args.context.scrollPaginationSignal)
            return new Promise<ReturnType<typeof makeResult>>(() => { })
        })

        const { result, rerender, unmount } = renderHook(
            (props: { key: string }) =>
                useScrollPagination({
                    loading: false,
                    data: { items: ['a', 'b'] },
                    fetchMore,
                    getItems,
                    pageSize: 2,
                    paginationKey: props.key,
                }),
            { initialProps: { key: 'a' } },
        )

        act(() => {
            result.current.containerElem(document.createElement('div'))
            triggerIntersection([{ isIntersecting: true }])
        })

        expect(signals).toHaveLength(1)
        expect(signals[0].aborted).toBe(false)

        rerender({ key: 'b' })

        expect(signals[0].aborted).toBe(true)

        act(() => {
            triggerIntersection([{ isIntersecting: true }])
        })

        expect(signals).toHaveLength(2)
        expect(signals[1]).not.toBe(signals[0])
        expect(signals[1].aborted).toBe(false)

        unmount()

        expect(signals[1].aborted).toBe(true)
    })
})

test('obsolete page responses cannot update the production cache', async () => {
    type Media = {
        __typename: 'Media'
        id: string
        title: string
    }

    type Data = {
        myTimeline: Media[]
    }

    type Variables = {
        onlyFavorites: boolean
        fromDate: string | null
        limit: number
        offset: number
    }

    type PendingRequest = {
        variables: Record<string, unknown>
        subscriber: Subscriber<ApolloLink.Result>
        cancelled: boolean
    }

    const query = gql`
    query PaginationRace(
      $onlyFavorites: Boolean
      $fromDate: Time
      $limit: Int
      $offset: Int
    ) {
      myTimeline(
        onlyFavorites: $onlyFavorites
        fromDate: $fromDate
        paginate: { limit: $limit, offset: $offset }
      ) {
        id
        title
      }
    }
  `

    const media = (id: string, title: string): Media => ({
        __typename: 'Media',
        id,
        title,
    })

    const variablesA: Variables = {
        onlyFavorites: false,
        fromDate: null,
        limit: 2,
        offset: 0,
    }
    const variablesB: Variables = {
        ...variablesA,
        onlyFavorites: true,
    }

    const cache = createMemoryCache()
    cache.writeQuery<Data, Variables>({
        query,
        variables: variablesA,
        data: {
            myTimeline: [media('shared', 'current'), media('a1', 'A1')],
        },
    })
    cache.writeQuery<Data, Variables>({
        query,
        variables: variablesB,
        data: {
            myTimeline: [media('shared', 'current'), media('b1', 'B1')],
        },
    })

    const requests: PendingRequest[] = []
    const transport = new ApolloLink(operation =>
        new Observable<ApolloLink.Result>(subscriber => {
            const request: PendingRequest = {
                variables: operation.variables,
                subscriber,
                cancelled: false,
            }
            requests.push(request)

            return () => {
                request.cancelled = true
            }
        }),
    )

    const client = new ApolloClient({
        cache,
        link: ApolloLink.from([
            notificationLink,
            paginationCancellationLink,
            transport,
        ]),
    })

    const wrapper = ({ children }: { children: ReactNode }) => (
        <ApolloProvider client={client}>{children}</ApolloProvider>
    )

    const getRaceItems = (data: Data) => data.myTimeline
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { })

    const { result, rerender, unmount } = renderHook(
        ({ onlyFavorites }: { onlyFavorites: boolean }) => {
            const variables = onlyFavorites ? variablesB : variablesA
            const queryResult = useQuery<Data, Variables>(query, {
                variables,
                notifyOnNetworkStatusChange: false,
            })
            const pagination = useScrollPagination<Data>({
                loading: queryResult.loading,
                data: queryResult.data,
                fetchMore: queryResult.fetchMore,
                getItems: getRaceItems,
                pageSize: 2,
                paginationKey: String(onlyFavorites),
            })

            return { queryResult, pagination }
        },
        {
            initialProps: { onlyFavorites: false },
            wrapper,
        },
    )

    try {
        await waitFor(() => {
            expect(result.current.queryResult.data?.myTimeline[1].id).toBe('a1')
        })

        act(() => {
            result.current.pagination.containerElem(document.createElement('div'))
            triggerIntersection([{ isIntersecting: true }])
        })
        await waitFor(() => expect(requests).toHaveLength(1))
        expect(requests[0].variables.offset).toBe(2)

        rerender({ onlyFavorites: true })
        await waitFor(() => {
            expect(result.current.queryResult.data?.myTimeline[1].id).toBe('b1')
            expect(requests[0].cancelled).toBe(true)
        })

        act(() => {
            triggerIntersection([{ isIntersecting: true }])
        })
        await waitFor(() => expect(requests).toHaveLength(2))

        rerender({ onlyFavorites: false })
        await waitFor(() => {
            expect(result.current.queryResult.data?.myTimeline[1].id).toBe('a1')
            expect(requests[1].cancelled).toBe(true)
        })

        act(() => {
            triggerIntersection([{ isIntersecting: true }])
        })
        await waitFor(() => expect(requests).toHaveLength(3))

        // Deliver the current page first.
        await act(async () => {
            requests[2].subscriber.next({
                data: { myTimeline: [media('a2', 'A2')] },
            })
            requests[2].subscriber.complete()
        })

        await waitFor(() => {
            expect(
                cache.readQuery<Data, Variables>({ query, variables: variablesA })
                    ?.myTimeline.map(item => item.id),
            ).toEqual(['shared', 'a1', 'a2'])
        })

        // These old sources try to deliver after cancellation.
        await act(async () => {
            requests[0].subscriber.next({
                data: {
                    myTimeline: [
                        media('shared', 'stale A'),
                        media('stale-a', 'stale A'),
                    ],
                },
            })
            requests[0].subscriber.complete()

            requests[1].subscriber.next({
                data: {
                    myTimeline: [
                        media('shared', 'stale B'),
                        media('stale-b', 'stale B'),
                    ],
                },
            })
            requests[1].subscriber.complete()
        })

        const cachedA = cache.readQuery<Data, Variables>({
            query,
            variables: variablesA,
        })
        const cachedB = cache.readQuery<Data, Variables>({
            query,
            variables: variablesB,
        })

        expect(cachedA?.myTimeline.map(item => item.id)).toEqual([
            'shared',
            'a1',
            'a2',
        ])
        expect(cachedB?.myTimeline.map(item => item.id)).toEqual([
            'shared',
            'b1',
        ])
        expect(cachedA?.myTimeline[0].title).toBe('current')
        expect(cachedB?.myTimeline[0].title).toBe('current')
        expect(cache.extract()['Media:stale-a']).toBeUndefined()
        expect(cache.extract()['Media:stale-b']).toBeUndefined()
        expect(errorSpy).not.toHaveBeenCalled()
    } finally {
        unmount()
        client.stop()
        errorSpy.mockRestore()
    }
})

test('a page started before a same-key refresh cannot update the refreshed cache', async () => {
    type FaceGroup = {
        __typename: 'FaceGroup'
        id: string
        label: string
    }

    type Data = {
        myFaceGroups: FaceGroup[]
    }

    type Variables = {
        limit: number
        offset: number
    }

    type PendingRequest = {
        variables: Record<string, unknown>
        subscriber: Subscriber<ApolloLink.Result>
    }

    const query = gql`
        query SameKeyRefreshPaginationRace($limit: Int, $offset: Int) {
            myFaceGroups(paginate: { limit: $limit, offset: $offset }) {
                id
                label
            }
        }
    `

    const group = (index: number, label: string): FaceGroup => ({
        __typename: 'FaceGroup',
        id: `group-${index}`,
        label,
    })

    const variables: Variables = { limit: 50, offset: 0 }
    const cache = createMemoryCache()

    cache.writeQuery<Data, Variables>({
        query,
        variables,
        data: {
            myFaceGroups: Array.from(
                { length: 50 },
                (_, index) => group(index, `old-${index}`),
            ),
        },
    })

    cache.writeQuery<Data, Variables>({
        query,
        variables: { ...variables, offset: 50 },
        data: {
            myFaceGroups: Array.from(
                { length: 50 },
                (_, index) => group(index + 50, `old-${index + 50}`),
            ),
        },
    })

    const requests: PendingRequest[] = []
    const transport = new ApolloLink(operation =>
        new Observable<ApolloLink.Result>(subscriber => {
            requests.push({
                variables: operation.variables,
                subscriber,
            })
        }),
    )

    const client = new ApolloClient({
        cache,
        link: ApolloLink.from([
            notificationLink,
            paginationCancellationLink,
            transport,
        ]),
    })

    const watched = client.watchQuery<Data, Variables>({
        query,
        variables,
        fetchPolicy: 'cache-first',
    })
    const subscription = watched.subscribe({})
    const controller = new AbortController()

    try {
        await waitFor(() => {
            expect(watched.getCurrentResult().data?.myFaceGroups).toHaveLength(100)
        })

        const page = watched.fetchMore({
            variables: { offset: 100 },
            context: {
                queryDeduplication: false,
                scrollPaginationSignal: controller.signal,
            },
        })
        // Cancellation may reject the page promise.
        const pageSettled = page.catch(() => undefined)

        await waitFor(() => expect(requests).toHaveLength(1))
        expect(requests[0].variables.offset).toBe(100)

        const refresh = client.query<Data, Variables>({
            query,
            variables,
            fetchPolicy: 'network-only',
        })

        await waitFor(() => expect(requests).toHaveLength(2))
        expect(requests[1].variables.offset).toBe(0)

        requests[1].subscriber.next({
            data: {
                myFaceGroups: Array.from(
                    { length: 50 },
                    (_, index) => group(index, `fresh-${index}`),
                ),
            },
        })
        requests[1].subscriber.complete()
        await refresh

        //Diagnostic check
        const refreshedResult = cache.readQuery<Data, Variables>({ query, variables })
        expect(refreshedResult?.myFaceGroups[0].label).toBe('fresh-0')
        expect(controller.signal.aborted).toBe(false)

        // The older page arrives after the first-page refresh.
        requests[0].subscriber.next({
            data: {
                myFaceGroups: [
                    group(0, 'stale'),
                    group(100, 'obsolete page'),
                ],
            },
        })
        requests[0].subscriber.complete()
        await pageSettled

        const result = cache.readQuery<Data, Variables>({ query, variables })

        expect(result?.myFaceGroups[0].label).toBe('fresh-0')
        expect(result?.myFaceGroups.map(item => item.id)).toEqual(
            Array.from({ length: 50 }, (_, index) => `group-${index}`),
        )
        expect(cache.extract()['FaceGroup:group-100']).toBeUndefined()
    } finally {
        controller.abort()
        subscription.unsubscribe()
        client.stop()
    }
})
