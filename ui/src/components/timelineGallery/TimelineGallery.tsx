import { useContext, useEffect, useReducer, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { gql, type TypedDocumentNode } from '@apollo/client'
import { useQuery } from '@apollo/client/react'
import TimelineGroupDate from './TimelineGroupDate'
import PresentView from '../photoGallery/presentView/PresentView'
import useURLParameters from '../../hooks/useURLParameters'
import useScrollPagination from '../../hooks/useScrollPagination'
import PaginateLoader from '../PaginateLoader'
import {
  MyTimelineQuery,
  MyTimelineQueryVariables,
} from './__generated__/TimelineGallery'
import {
  getActiveTimelineImage as getActiveTimelineMedia,
  timelineGalleryReducer,
} from './timelineGalleryReducer'
import TimelineFilters from './TimelineFilters'
import { SidebarContext } from '../sidebar/Sidebar'
import MediaSidebar from '../sidebar/MediaSidebar/MediaSidebar'

export const MY_TIMELINE_QUERY: TypedDocumentNode<
  MyTimelineQuery,
  MyTimelineQueryVariables
> = gql`
  query myTimeline(
    $onlyFavorites: Boolean
    $limit: Int
    $offset: Int
    $fromDate: Time
  ) {
    myTimeline(
      onlyFavorites: $onlyFavorites
      fromDate: $fromDate
      paginate: { limit: $limit, offset: $offset }
    ) {
      id
      title
      type
      blurhash
      thumbnail {
        url
        width
        height
      }
      highRes {
        url
        width
        height
      }
      videoWeb {
        url
      }
      favorite
      album {
        id
        title
      }
      date
    }
  }
`

export type TimelineGroup = {
  date: string
  albums: TimelineGroupAlbum[]
}

export type TimelineGroupAlbum = {
  id: string
  title: string
  media: MyTimelineQuery['myTimeline']
}

const TimelineGallery = () => {
  const { t } = useTranslation()
  const { updateSidebar } = useContext(SidebarContext)
  const [sidebarOwner] = useState(() => Symbol('TimelineGallerySidebar'))

  const { getParam, setParam } = useURLParameters()

  const onlyFavorites = getParam('favorites') === '1'
  const setOnlyFavorites = (favorites: boolean) =>
    setParam('favorites', favorites ? '1' : null)

  const filterDate = getParam('date')
  const setFilterDate = (date: string | null) => setParam('date', date)

  const [mediaState, dispatchMedia] = useReducer(timelineGalleryReducer, {
    presenting: false,
    timelineGroups: [],
    activeIndex: {
      date: -1,
      album: -1,
      media: -1,
    },
  })

  const fromDate = filterDate
    ? `${Number.parseInt(filterDate) + 1}-01-01T00:00:00Z`
    : undefined

  const { data, error, loading, fetchMore } = useQuery(MY_TIMELINE_QUERY, {
    variables: {
      onlyFavorites,
      fromDate,
      offset: 0,
      limit: 200,
    },
  })

  const { containerElem, loadingMore } = useScrollPagination<MyTimelineQuery>({
    loading,
    fetchMore,
    data,
    paginationKey: JSON.stringify([onlyFavorites, fromDate]),
    getItems: data => data.myTimeline,
    pageSize: 200,
  })

  useEffect(() => {
    if (data === undefined) return

    dispatchMedia({
      type: 'replaceTimelineGroups',
      timeline: data.myTimeline,
    })
  }, [data])

  const activeMedia = getActiveTimelineMedia({ mediaState })

  useEffect(() => {
    updateSidebar(
      activeMedia === undefined ? null : <MediaSidebar media={activeMedia} />,
      sidebarOwner,
      sidebarOwner
    )
  }, [activeMedia, sidebarOwner, updateSidebar])

  useEffect(
    () => () => updateSidebar(null, sidebarOwner),
    [sidebarOwner, updateSidebar]
  )

  if (error) {
    return <div>{error.message}</div>
  }

  const timelineGroups = mediaState.timelineGroups.map((group, i) => (
    <TimelineGroupDate
      key={`${group.date}-${i}`}
      groupIndex={i}
      mediaState={mediaState}
      dispatchMedia={dispatchMedia}
      sidebarOwner={sidebarOwner}
    />
  ))

  return (
    <div className="overflow-x-hidden">
      <TimelineFilters
        onlyFavorites={onlyFavorites}
        setOnlyFavorites={setOnlyFavorites}
        filterDate={filterDate}
        setFilterDate={setFilterDate}
      />
      <div className="-mx-3 flex flex-wrap" ref={containerElem}>
        {timelineGroups}
      </div>
      <PaginateLoader
        active={loadingMore}
        text={t('general.loading.paginate.media', 'Loading more media')}
      />
      {mediaState.presenting && activeMedia !== undefined && (
        <PresentView
          data-testid="present-view"
          activeMedia={activeMedia}
          dispatchMedia={dispatchMedia}
        />
      )}
    </div>
  )
}

export default TimelineGallery
