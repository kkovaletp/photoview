import { PresentMarker } from './PlacesPage'
import {
  MediaGalleryState,
  PhotoGalleryAction,
  mediaGalleryReducer,
} from '../../components/photoGallery/mediaGalleryReducer'

export interface PlacesState extends MediaGalleryState {
  presentMarker?: PresentMarker
}

export type PlacesAction =
  | PhotoGalleryAction
  | { type: 'replacePresentMarker'; marker?: PresentMarker }
  | {
    type: 'setMarkerMedia'
    marker: PresentMarker
    media: MediaGalleryState['media']
  }

export function placesReducer(
  state: PlacesState,
  action: PlacesAction
): PlacesState {
  if (action.type === 'replacePresentMarker') {
    const sameMarker =
      state.presentMarker != null &&
      action.marker != null &&
      state.presentMarker.cluster === action.marker.cluster &&
      state.presentMarker.id === action.marker.id

    const hasActiveMedia =
      Number.isInteger(state.activeIndex) &&
      state.activeIndex >= 0 &&
      state.media[state.activeIndex] != null

    if (sameMarker && hasActiveMedia) {
      return { ...state, presenting: true }
    }

    return {
      ...state,
      // A new object also starts a new request when the same marker is retried.
      presentMarker: action.marker == null ? undefined : { ...action.marker },
      presenting: false,
      activeIndex: -1,
      media: [],
    }
  }

  if (action.type === 'setMarkerMedia') {
    // Ignore a response from an earlier marker selection or retry.
    if (state.presentMarker !== action.marker) {
      return state
    }

    return {
      ...state,
      media: action.media,
      activeIndex: action.media.length > 0 ? 0 : -1,
      presenting: action.media.length > 0,
    }
  }

  return mediaGalleryReducer(state, action)
}
