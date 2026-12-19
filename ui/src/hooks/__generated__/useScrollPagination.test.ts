import * as Types from '../../__generated__/globalTypes'

/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] }
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> =
  | T
  | {
      [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never
    }
export type PaginationRaceQueryVariables = Exact<{
  onlyFavorites?: boolean | null | undefined
  fromDate?: string | null | undefined
  limit?: number | null | undefined
  offset?: number | null | undefined
}>

export type PaginationRaceQuery = {
  __typename: 'Query'
  myTimeline: Array<{ __typename: 'Media'; id: string; title: string }>
}

export type SameKeyRefreshPaginationRaceQueryVariables = Exact<{
  limit?: number | null | undefined
  offset?: number | null | undefined
}>

export type SameKeyRefreshPaginationRaceQuery = {
  __typename: 'Query'
  myFaceGroups: Array<{
    __typename: 'FaceGroup'
    id: string
    label: string | null
  }>
}
