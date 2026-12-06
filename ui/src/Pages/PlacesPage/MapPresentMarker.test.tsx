import { vi, describe, test, expect, beforeEach } from 'vitest'

const mockApollo = vi.hoisted(() => ({
  loadMedia: vi.fn(),
}))

vi.mock('@apollo/client/react', async importOriginal => {
  const actual = await importOriginal<typeof import('@apollo/client/react')>()
  return {
    ...actual,
    useLazyQuery: () => [mockApollo.loadMedia, {}],
  }
})

vi.mock('../../components/photoGallery/presentView/PresentView', () => ({
  default: ({
    activeMedia,
    dispatchMedia,
  }: {
    activeMedia: { id: string }
    dispatchMedia: (action: { type: 'closePresentMode' }) => void
  }) => (
    <div data-testid="present-view">
      <span data-testid="active-media-id">{activeMedia.id}</span>
      <button onClick={() => dispatchMedia({ type: 'closePresentMode' })}>
        Close
      </button>
    </div>
  ),
}))

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useReducer } from 'react'
import type * as mapboxgl from 'mapbox-gl/esm'
import { MediaType } from '../../__generated__/globalTypes'
import MapPresentMarker from './MapPresentMarker'
import { placesReducer, type PlacesState } from './placesReducer'

const media = (id: string): PlacesState['media'][number] => ({
  __typename: 'Media',
  id,
  type: MediaType.Photo,
  highRes: null,
  thumbnail: null,
  videoWeb: null,
  blurhash: null,
  favorite: false,
})

const initialState: PlacesState = {
  presenting: false,
  activeIndex: -1,
  media: [],
}

const map = {
  querySourceFeatures: vi.fn(() => [
    { properties: { media_id: 'a' } },
    { properties: { media_id: 'b' } },
  ]),
} as unknown as mapboxgl.Map

function Harness() {
  const [state, dispatch] = useReducer(placesReducer, initialState)

  return (
    <>
      <button
        onClick={() =>
          dispatch({
            type: 'replacePresentMarker',
            marker: { id: 'a', cluster: false },
          })
        }
      >
        Marker A
      </button>
      <button
        onClick={() =>
          dispatch({
            type: 'replacePresentMarker',
            marker: { id: 'b', cluster: false },
          })
        }
      >
        Marker B
      </button>
      <MapPresentMarker
        map={map}
        markerMediaState={state}
        dispatchMarkerMedia={dispatch}
      />
    </>
  )
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

type LoadResult = { data: { mediaList: PlacesState['media'] } }

describe('MapPresentMarker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockApollo.loadMedia.mockReset()
  })

  test('opens the selected media and reopens it without another load', async () => {
    mockApollo.loadMedia.mockResolvedValue({
      data: { mediaList: [media('a')] },
    })

    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Marker A' }))

    expect(await screen.findByTestId('active-media-id')).toHaveTextContent('a')
    expect(mockApollo.loadMedia).toHaveBeenCalledWith({
      variables: { mediaIDs: ['a'] },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByTestId('present-view')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Marker A' }))
    expect(screen.getByTestId('active-media-id')).toHaveTextContent('a')
    expect(mockApollo.loadMedia).toHaveBeenCalledTimes(1)
  })

  test.each(['empty', 'failed'] as const)(
    'retries an %s load when the marker is clicked again',
    async outcome => {
      const first = deferred<LoadResult>()
      mockApollo.loadMedia
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce({ data: { mediaList: [media('a')] } })

      render(<Harness />)
      fireEvent.click(screen.getByRole('button', { name: 'Marker A' }))

      await waitFor(() => expect(mockApollo.loadMedia).toHaveBeenCalledTimes(1))

      await act(async () => {
        if (outcome === 'empty') {
          first.resolve({ data: { mediaList: [] } })
        } else {
          first.reject(new Error('load failed'))
        }
        await first.promise.catch(() => undefined)
      })

      expect(screen.queryByTestId('present-view')).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Marker A' }))
      expect(await screen.findByTestId('active-media-id')).toHaveTextContent('a')
      expect(mockApollo.loadMedia).toHaveBeenCalledTimes(2)
    }
  )

  test('retries a marker clicked again while its first load is pending', async () => {
    const first = deferred<LoadResult>()
    mockApollo.loadMedia
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ data: { mediaList: [media('new')] } })

    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Marker A' }))
    await waitFor(() => expect(mockApollo.loadMedia).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByRole('button', { name: 'Marker A' }))
    expect(await screen.findByTestId('active-media-id')).toHaveTextContent('new')

    await act(async () => {
      first.resolve({ data: { mediaList: [media('old')] } })
      await first.promise
    })

    expect(screen.getByTestId('active-media-id')).toHaveTextContent('new')
  })

  test('does not show an earlier marker response after selecting another marker', async () => {
    const first = deferred<LoadResult>()
    mockApollo.loadMedia
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ data: { mediaList: [media('b')] } })

    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Marker A' }))
    await waitFor(() => expect(mockApollo.loadMedia).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByRole('button', { name: 'Marker B' }))
    expect(await screen.findByTestId('active-media-id')).toHaveTextContent('b')

    await act(async () => {
      first.resolve({ data: { mediaList: [media('a')] } })
      await first.promise
    })

    expect(screen.getByTestId('active-media-id')).toHaveTextContent('b')
  })

  test('does not render PresentView without active media', () => {
    render(
      <MapPresentMarker
        map={null}
        markerMediaState={{
          ...initialState,
          presenting: true,
          activeIndex: 0,
        }}
        dispatchMarkerMedia={vi.fn()}
      />
    )

    expect(screen.queryByTestId('present-view')).toBeNull()
  })

  test('loads the media IDs from a cluster', async () => {
    const getClusterLeaves = vi.fn(
      (
        _id: number,
        _limit: number,
        _offset: number,
        callback: (
          error: Error | null,
          features: Array<{ properties: { media_id: string } }>
        ) => void
      ) => callback(null, [{ properties: { media_id: 'a' } }])
    )
    const clusterMap = {
      getSource: () => ({ getClusterLeaves }),
    } as unknown as mapboxgl.Map

    mockApollo.loadMedia.mockResolvedValue({
      data: { mediaList: [media('a')] },
    })
    const dispatch = vi.fn()
    const marker = { id: 42, cluster: true }

    render(
      <MapPresentMarker
        map={clusterMap}
        markerMediaState={{ ...initialState, presentMarker: marker }}
        dispatchMarkerMedia={dispatch}
      />
    )

    await waitFor(() => {
      expect(getClusterLeaves).toHaveBeenCalledWith(
        42,
        1000,
        0,
        expect.any(Function)
      )
      expect(mockApollo.loadMedia).toHaveBeenCalledWith({
        variables: { mediaIDs: ['a'] },
      })
      expect(dispatch).toHaveBeenCalledWith({
        type: 'setMarkerMedia',
        marker,
        media: [media('a')],
      })
    })
  })
})
