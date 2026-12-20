import { useApolloClient, useQuery } from '@apollo/client/react'
import { useEffect, useReducer } from 'react'
import { useTranslation } from 'react-i18next'
import PaginateLoader from '../../../components/PaginateLoader'
import MediaGallery from '../../../components/photoGallery/MediaGallery'
import { mediaGalleryReducer } from '../../../components/photoGallery/mediaGalleryReducer'
import useScrollPagination from '../../../hooks/useScrollPagination'
import FaceGroupTitle from './FaceGroupTitle'
import {
  SINGLE_FACE_GROUP,
  SINGLE_FACE_GROUP_PAGE,
  type SingleFaceGroupPageData,
} from './singleFaceGroupQuery'
import type { SingleFaceGroupQueryVariables } from './__generated__/singleFaceGroupQuery'

type SingleFaceGroupProps = {
  faceGroupID: string
}

const SingleFaceGroup = ({ faceGroupID }: SingleFaceGroupProps) => {
  const { t } = useTranslation()
  const client = useApolloClient()

  const { data, error, loading } = useQuery(SINGLE_FACE_GROUP, {
    variables: {
      limit: 200,
      offset: 0,
      id: faceGroupID,
    },
  })

  const [mediaState, dispatchMedia] = useReducer(mediaGalleryReducer, {
    presenting: false,
    activeIndex: -1,
    media: [],
  })

  const { containerElem, loadingMore } =
    useScrollPagination<SingleFaceGroupPageData>({
      loading,
      fetchMore: async args => {
        const variables: SingleFaceGroupQueryVariables = {
          id: faceGroupID,
          limit: 200,
          offset: args.variables.offset,
        }

        const result = await client.query({
          query: SINGLE_FACE_GROUP_PAGE,
          variables,
          context: args.context,
          fetchPolicy: 'no-cache',
          errorPolicy: 'none',
        })

        if (!args.context.scrollPaginationSignal.aborted) {
          client.cache.writeQuery({
            query: SINGLE_FACE_GROUP_PAGE,
            variables,
            data: result.data,
          })
        }

        return result
      },
      data,
      getItems: data => data.faceGroup?.imageFaces ?? [],
      paginationKey: faceGroupID,
      pageSize: 200,
    })

  useEffect(() => {
    const media = data?.faceGroup?.imageFaces?.map(x => x.media) ?? []
    dispatchMedia({ type: 'replaceMedia', media })
  }, [data])

  const faceGroup = data?.faceGroup

  if (error) {
    return <div>{error.message}</div>
  }

  if (data && !data.faceGroup) {
    return <div>{t('general.notFound', 'Face group not found')}</div>
  }

  return (
    <div ref={containerElem}>
      <FaceGroupTitle faceGroup={faceGroup} />
      <div>
        <MediaGallery
          loading={loading || loadingMore}
          dispatchMedia={dispatchMedia}
          mediaState={mediaState}
        />
        <PaginateLoader
          active={loadingMore}
          text={t('general.loading.paginate.media', 'Loading more media')}
        />
      </div>
    </div>
  )
}

export default SingleFaceGroup
