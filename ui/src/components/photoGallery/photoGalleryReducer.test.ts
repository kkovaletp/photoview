import { mediaGalleryReducer, MediaGalleryState } from './mediaGalleryReducer'
import { MediaType } from '../../__generated__/globalTypes'

describe('photo gallery reducer', () => {
  const defaultState: MediaGalleryState = {
    presenting: false,
    activeIndex: 0,
    media: [
      {
        __typename: 'Media',
        id: '1',
        highRes: null,
        thumbnail: null,
        videoWeb: null,
        blurhash: null,
        type: MediaType.Photo,
        favorite: false,
      },
      {
        __typename: 'Media',
        id: '2',
        highRes: null,
        thumbnail: null,
        videoWeb: null,
        blurhash: null,
        type: MediaType.Photo,
        favorite: false,
      },
      {
        __typename: 'Media',
        id: '3',
        highRes: null,
        thumbnail: null,
        videoWeb: null,
        blurhash: null,
        type: MediaType.Photo,
        favorite: false,
      },
    ],
  }

  test('next image', () => {
    expect(mediaGalleryReducer(defaultState, { type: 'nextImage' })).toEqual({
      ...defaultState,
      activeIndex: 1,
    })

    expect(
      mediaGalleryReducer(
        { ...defaultState, activeIndex: 2 },
        { type: 'nextImage' }
      )
    ).toEqual({
      ...defaultState,
      activeIndex: 0,
    })
  })

  test('previous image', () => {
    expect(
      mediaGalleryReducer(defaultState, { type: 'previousImage' })
    ).toEqual({
      ...defaultState,
      activeIndex: 2,
    })

    expect(
      mediaGalleryReducer(
        { ...defaultState, activeIndex: 2 },
        { type: 'previousImage' }
      )
    ).toEqual({
      ...defaultState,
      activeIndex: 1,
    })
  })

  test('select image', () => {
    expect(
      mediaGalleryReducer(defaultState, { type: 'selectImage', index: 1 })
    ).toEqual({
      ...defaultState,
      activeIndex: 1,
    })

    expect(
      mediaGalleryReducer(defaultState, { type: 'selectImage', index: 100 })
    ).toEqual({
      ...defaultState,
      activeIndex: 2,
    })

    expect(
      mediaGalleryReducer(defaultState, { type: 'selectImage', index: -5 })
    ).toEqual({
      ...defaultState,
      activeIndex: 0,
    })
  })

  test('present mode', () => {
    const openState = mediaGalleryReducer(defaultState, {
      type: 'openPresentMode',
      activeIndex: 2,
    })

    expect(openState).toEqual({
      ...defaultState,
      presenting: true,
      activeIndex: 2,
    })

    expect(
      mediaGalleryReducer(openState, { type: 'closePresentMode' })
    ).toEqual({
      ...openState,
      presenting: false,
    })
  })

  test.each([-1, 3, 10, 1.5, NaN, Infinity])(
    'does not open invalid index %s',
    activeIndex => {
      expect(
        mediaGalleryReducer(defaultState, {
          type: 'openPresentMode',
          activeIndex,
        })
      ).toBe(defaultState)
    }
  )

  test('does not open an empty media list', () => {
    const state: MediaGalleryState = {
      ...defaultState,
      media: [],
    }

    expect(
      mediaGalleryReducer(state, {
        type: 'openPresentMode',
        activeIndex: 0,
      })
    ).toBe(state)
  })
})
