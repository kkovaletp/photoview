import { gql, type TypedDocumentNode } from '@apollo/client'
import { useQuery } from '@apollo/client/react'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import styled from 'styled-components'
import Layout from '../../components/layout/Layout'
import AlbumGallery, { ALBUM_GALLERY_FRAGMENT } from '../../components/albumGallery/AlbumGallery'
import { MEDIA_GALLERY_FRAGMENT } from '../../components/photoGallery/fragments'
import PaginateLoader from '../../components/PaginateLoader'
import useScrollPagination from '../../hooks/useScrollPagination'
import useURLParameters from '../../hooks/useURLParameters'
import useOrderingParams from '../../hooks/useOrderingParams'
import {
  ShareAlbumQueryQuery,
  ShareAlbumQueryQueryVariables,
} from './__generated__/AlbumSharePage'

export const SHARE_ALBUM_QUERY: TypedDocumentNode<
  ShareAlbumQueryQuery,
  ShareAlbumQueryQueryVariables
> = gql`
  ${MEDIA_GALLERY_FRAGMENT}
  ${ALBUM_GALLERY_FRAGMENT}
  query shareAlbumQuery(
    $id: ID!
    $token: String!
    $password: String
    $limit: Int!
    $offset: Int!
    $mediaOrderBy: String!
    $orderDirection: OrderDirection!
    $onlyFavorites: Boolean
  ) {
    album(id: $id, tokenCredentials: { token: $token, password: $password }) {
      ...AlbumGalleryFields
    }
  }
`

const AlbumSharePageWrapper = styled.div`
  height: 100%;
`

type AlbumSharePageProps = {
  albumID: string
  token: string
  password: string | null
  headerAction?: ReactNode
}

const AlbumSharePage = ({
  albumID,
  token,
  password,
  headerAction,
}: AlbumSharePageProps) => {
  const { t } = useTranslation()

  const urlParams = useURLParameters()
  const orderParams = useOrderingParams(urlParams)

  const { data, error, loading, fetchMore } = useQuery(SHARE_ALBUM_QUERY, {
    variables: {
      id: albumID,
      token,
      password,
      limit: 200,
      offset: 0,
      mediaOrderBy: orderParams.orderBy,
      orderDirection: orderParams.orderDirection,
      onlyFavorites: false,
    },
  })

  const { containerElem, loadingMore } = useScrollPagination<ShareAlbumQueryQuery>({
    loading,
    fetchMore,
    data,
    getItems: data => data.album.media,
    pageSize: 200,
    paginationKey: JSON.stringify([
      albumID,
      token,
      password,
      orderParams.orderBy,
      orderParams.orderDirection,
    ]),
  })

  if (error) {
    return <div>{error.message}</div>
  }

  const album = data?.album

  return (
    <AlbumSharePageWrapper data-testid="AlbumSharePage">
      <Layout
        title={
          album ? album.title : t('general.loading.album', 'Loading album')
        }
        headerAction={headerAction}
      >
        <AlbumGallery
          ref={containerElem}
          album={album}
          customAlbumLink={albumId => `/share/${token}/${albumId}`}
          showFilter
          setOrdering={orderParams.setOrdering}
          ordering={orderParams}
        />
        <PaginateLoader
          active={loadingMore}
          text={t('general.loading.paginate.media', 'Loading more media')}
        />
      </Layout>
    </AlbumSharePageWrapper>
  )
}

export default AlbumSharePage
