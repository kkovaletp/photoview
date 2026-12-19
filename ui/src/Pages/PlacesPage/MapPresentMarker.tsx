import { gql, type TypedDocumentNode } from '@apollo/client'
import { useLazyQuery } from '@apollo/client/react'
import { Dispatch, useEffect } from 'react'
import PresentView from '../../components/photoGallery/presentView/PresentView'
import type * as mapboxgl from 'mapbox-gl/esm'
import { PresentMarker } from './PlacesPage'
import {
  PlacePageQueryMediaQuery,
  PlacePageQueryMediaQueryVariables,
} from './__generated__/MapPresentMarker'
import { MEDIA_GALLERY_FRAGMENT } from '../../components/photoGallery/fragments'
import { PlacesAction, PlacesState } from './placesReducer'

const QUERY_MEDIA: TypedDocumentNode<
  PlacePageQueryMediaQuery,
  PlacePageQueryMediaQueryVariables
> = gql`
  query placePageQueryMedia($mediaIDs: [ID!]!) {
    mediaList(ids: $mediaIDs) {
      ...MediaGalleryFields
    }
  }
  ${MEDIA_GALLERY_FRAGMENT}
`

const getMediaFromMarker = (map: mapboxgl.Map, presentMarker: PresentMarker) =>
  new Promise<MediaMarker[]>((resolve, reject) => {
    const { cluster, id } = presentMarker

    if (cluster) {
      const mediaSource = map.getSource('media') as mapboxgl.GeoJSONSource

      mediaSource.getClusterLeaves(id as number, 1000, 0, (error, features) => {
        if (error) {
          reject(error)
          return
        }
        if (!features) {
          resolve([])
          return
        }

        const media = features.map(feat => feat.properties) as MediaMarker[]
        resolve(media)
      })
    } else {
      const features = map.querySourceFeatures('media')
      const media = features.find(f => f.properties?.media_id == id)
        ?.properties as MediaMarker | undefined

      if (media === undefined) {
        reject(new Error('ERROR: media is undefined'))
        return
      }

      resolve([media])
    }
  })

export interface MediaMarker {
  id: number
  thumbnail: string
  cluster: boolean
  point_count_abbreviated: number
  cluster_id: string
  media_id: string
}

type MapPresetMarkerProps = {
  map: mapboxgl.Map | null
  markerMediaState: PlacesState
  dispatchMarkerMedia: Dispatch<PlacesAction>
}

/**
 * Full-screen present-view that works with PlacesState
 */
const MapPresentMarker = ({
  map,
  markerMediaState,
  dispatchMarkerMedia,
}: MapPresetMarkerProps) => {
  const [loadMedia] = useLazyQuery(QUERY_MEDIA)

  useEffect(() => {
    const presentMarker = markerMediaState.presentMarker
    if (presentMarker == null || map == null) {
      dispatchMarkerMedia({ type: 'closePresentMode' })
      return
    }

    let cancelled = false

    const loadMarkerMedia = async () => {
      try {
        const mediaMarkers = await getMediaFromMarker(map, presentMarker)

        if (cancelled) return

        const result = await loadMedia({
          variables: {
            mediaIDs: mediaMarkers.map(marker => marker.media_id),
          },
        })

        if (cancelled) return

        dispatchMarkerMedia({
          type: 'setMarkerMedia',
          marker: presentMarker,
          media: result.data?.mediaList ?? [],
        })
      } catch {
        if (cancelled) return

        dispatchMarkerMedia({
          type: 'setMarkerMedia',
          marker: presentMarker,
          media: [],
        })
      }
    }

    void loadMarkerMedia()

    return () => {
      cancelled = true
    }
  }, [markerMediaState.presentMarker, map, loadMedia, dispatchMarkerMedia])

  const activeMedia = markerMediaState.media[markerMediaState.activeIndex]

  if (!markerMediaState.presenting || activeMedia == null) {
    return null
  }

  return (
    <PresentView
      activeMedia={activeMedia}
      dispatchMedia={dispatchMarkerMedia}
    />
  )
}

export default MapPresentMarker
