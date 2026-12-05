import { MediaType } from '../../__generated__/globalTypes'
import { placesReducer, type PlacesState } from './placesReducer'
import type { PresentMarker } from './PlacesPage'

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

describe('places reducer', () => {
  const defaultState: PlacesState = {
    presenting: false,
    activeIndex: -1,
    media: [],
  }

  const markerA: PresentMarker = { id: 1, cluster: false }
  const markerB: PresentMarker = { id: 2, cluster: false }

  test('starts loading a selected marker', () => {
    const result = placesReducer(defaultState, {
      type: 'replacePresentMarker',
      marker: markerA,
    })

    expect(result).toEqual({
      ...defaultState,
      presentMarker: markerA,
    })
    expect(result.presentMarker).not.toBe(markerA)
  })

  test('reopens the same marker when its active media exists', () => {
    const state: PlacesState = {
      ...defaultState,
      presentMarker: markerA,
      media: [media('1'), media('2')],
      activeIndex: 1,
    }

    expect(
      placesReducer(state, {
        type: 'replacePresentMarker',
        marker: { ...markerA },
      })
    ).toEqual({ ...state, presenting: true })
  })

  test('retries the same marker when no active media exists', () => {
    const state: PlacesState = {
      ...defaultState,
      presentMarker: markerA,
    }

    const result = placesReducer(state, {
      type: 'replacePresentMarker',
      marker: markerA,
    })

    expect(result).toEqual(state)
    expect(result.presentMarker).not.toBe(state.presentMarker)
  })

  test('clears old media when a different marker is selected', () => {
    const state: PlacesState = {
      presentMarker: markerA,
      media: [media('1')],
      activeIndex: 0,
      presenting: true,
    }

    expect(
      placesReducer(state, {
        type: 'replacePresentMarker',
        marker: markerB,
      })
    ).toEqual({
      presentMarker: markerB,
      media: [],
      activeIndex: -1,
      presenting: false,
    })
  })

  test('treats a different cluster flag as a different marker', () => {
    const state: PlacesState = {
      presentMarker: markerA,
      media: [media('1')],
      activeIndex: 0,
      presenting: true,
    }

    expect(
      placesReducer(state, {
        type: 'replacePresentMarker',
        marker: { id: 1, cluster: true },
      })
    ).toEqual({
      presentMarker: { id: 1, cluster: true },
      media: [],
      activeIndex: -1,
      presenting: false,
    })
  })

  test('clears the marker and media', () => {
    const state: PlacesState = {
      presentMarker: markerA,
      media: [media('1')],
      activeIndex: 0,
      presenting: true,
    }

    expect(
      placesReducer(state, {
        type: 'replacePresentMarker',
        marker: undefined,
      })
    ).toEqual(defaultState)
  })

  test('opens media returned for the current marker', () => {
    const state: PlacesState = {
      ...defaultState,
      presentMarker: markerA,
    }
    const items = [media('1'), media('2')]

    expect(
      placesReducer(state, {
        type: 'setMarkerMedia',
        marker: markerA,
        media: items,
      })
    ).toEqual({
      ...state,
      media: items,
      activeIndex: 0,
      presenting: true,
    })
  })

  test('keeps the viewer closed when the current marker has no media', () => {
    const state: PlacesState = {
      ...defaultState,
      presentMarker: markerA,
    }

    expect(
      placesReducer(state, {
        type: 'setMarkerMedia',
        marker: markerA,
        media: [],
      })
    ).toEqual(state)
  })

  test('ignores a response from an earlier marker or retry', () => {
    const state: PlacesState = {
      ...defaultState,
      presentMarker: { ...markerA },
    }

    expect(
      placesReducer(state, {
        type: 'setMarkerMedia',
        marker: markerA,
        media: [media('old')],
      })
    ).toBe(state)
  })

  test('delegates openPresentMode for an existing media item', () => {
    const state: PlacesState = {
      ...defaultState,
      media: [media('1'), media('2'), media('3')],
    }

    expect(
      placesReducer(state, {
        type: 'openPresentMode',
        activeIndex: 2,
      })
    ).toEqual({ ...state, presenting: true, activeIndex: 2 })
  })

  test('does not open an empty media list', () => {
    expect(
      placesReducer(defaultState, {
        type: 'openPresentMode',
        activeIndex: 2,
      })
    ).toBe(defaultState)
  })

  test('delegates closePresentMode', () => {
    const state: PlacesState = {
      ...defaultState,
      media: [media('1')],
      activeIndex: 0,
      presenting: true,
    }

    expect(
      placesReducer(state, { type: 'closePresentMode' })
    ).toEqual({ ...state, presenting: false })
  })

  test('delegates replaceMedia', () => {
    const state: PlacesState = {
      ...defaultState,
      media: [media('1')],
      activeIndex: 0,
      presenting: true,
    }

    expect(
      placesReducer(state, { type: 'replaceMedia', media: [] })
    ).toEqual(defaultState)
  })
})
