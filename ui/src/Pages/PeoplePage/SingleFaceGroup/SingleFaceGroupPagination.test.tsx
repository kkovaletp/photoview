import { ApolloClient, ApolloLink } from '@apollo/client'
import { ApolloProvider } from '@apollo/client/react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { getOperationAST, Kind } from 'graphql'
import { Observable, type Subscriber } from 'rxjs'
import { expect, test, vi } from 'vitest'

import { MediaType } from '../../../__generated__/globalTypes'
import {
  createMemoryCache,
  notificationLink,
  paginationCancellationLink,
} from '../../../apolloClient'
import SingleFaceGroup from './SingleFaceGroup'
import { SINGLE_FACE_GROUP } from './singleFaceGroupQuery'
import type {
  SingleFaceGroupQuery,
  SingleFaceGroupQueryVariables,
} from './__generated__/singleFaceGroupQuery'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}))

vi.mock('../../../components/photoGallery/MediaGallery', () => ({
  default: () => null,
}))

vi.mock('./MergeFaceGroupsModal', () => ({
  default: () => null,
  MergeFaceGroupsModalState: {
    Closed: 'closed',
    SelectPreselectedRole: 'select_preselected_role',
  },
}))

vi.mock('./MoveImageFacesModal', () => ({
  default: () => null,
}))

vi.mock('./DetachImageFacesModal', () => ({
  default: () => null,
}))

type Face = SingleFaceGroupQuery['faceGroup']['imageFaces'][number]

function makeFace(index: number): Face {
  return {
    __typename: 'ImageFace',
    id: `face-${index}`,
    rectangle: {
      __typename: 'FaceRectangle',
      minX: 0,
      maxX: 1,
      minY: 0,
      maxY: 1,
    },
    media: {
      __typename: 'Media',
      id: `media-${index}`,
      title: `Photo ${index}`,
      type: MediaType.Photo,
      blurhash: null,
      favorite: false,
      thumbnail: null,
      highRes: null,
      videoWeb: null,
    },
  }
}

type PendingRequest = {
  operation: ApolloLink.Operation
  subscriber: Subscriber<ApolloLink.Result>
}

test('a delayed photo page cannot restore a label after a rename', async () => {
  let intersectionCallback: IntersectionObserverCallback | undefined
  const observe = vi.fn()

  vi.stubGlobal(
    'IntersectionObserver',
    vi.fn(function (callback: IntersectionObserverCallback) {
      intersectionCallback = callback
      return {
        observe,
        unobserve: vi.fn(),
        disconnect: vi.fn(),
        takeRecords: vi.fn(),
        root: null,
        rootMargin: '',
        thresholds: [],
      }
    })
  )

  const variables: SingleFaceGroupQueryVariables = {
    id: 'group-1',
    limit: 200,
    offset: 0,
  }

  const cache = createMemoryCache()
  cache.writeQuery<SingleFaceGroupQuery, SingleFaceGroupQueryVariables>({
    query: SINGLE_FACE_GROUP,
    variables,
    data: {
      __typename: 'Query',
      faceGroup: {
        __typename: 'FaceGroup',
        id: 'group-1',
        label: 'Alice',
        imageFaces: Array.from({ length: 200 }, (_, index) => makeFace(index)),
      },
    },
  })

  const requests: PendingRequest[] = []
  const transport = new ApolloLink(operation =>
    new Observable<ApolloLink.Result>(subscriber => {
      requests.push({ operation, subscriber })
    })
  )

  const client = new ApolloClient({
    cache,
    link: ApolloLink.from([
      notificationLink,
      paginationCancellationLink,
      transport,
    ]),
  })

  const { unmount } = render(
    <ApolloProvider client={client}>
      <SingleFaceGroup faceGroupID="group-1" />
    </ApolloProvider>
  )

  const triggerIntersection = async () => {
    expect(intersectionCallback).toBeDefined()
    await act(async () => {
      intersectionCallback!(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver
      )
    })
  }

  try {
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Alice' })).toBeInTheDocument()
      expect(observe).toHaveBeenCalled()
    })

    // Start the next photo page but do not deliver its response yet.
    await triggerIntersection()
    await waitFor(() => expect(requests).toHaveLength(1))

    const page = requests[0]
    expect(page.operation.variables).toEqual({
      id: 'group-1',
      limit: 200,
      offset: 200,
    })

    // Rename the person while the photo page is pending.
    fireEvent.click(screen.getByRole('button', { name: 'Change label' }))
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Bob' } })
    fireEvent.keyUp(input, { key: 'Enter', code: 'Enter' })

    await waitFor(() => expect(requests).toHaveLength(2))
    const rename = requests[1]
    expect(rename.operation.operationName).toBe('setGroupLabel')
    expect(rename.operation.variables).toEqual({
      groupID: 'group-1',
      label: 'Bob',
    })

    await act(async () => {
      rename.subscriber.next({
        data: {
          setFaceGroupLabel: {
            __typename: 'FaceGroup',
            id: 'group-1',
            label: 'Bob',
          },
        },
      })
      rename.subscriber.complete()
    })

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bob' })).toBeInTheDocument()
      expect(page.subscriber.closed).toBe(false)
    })

    // Simulate a server response based on the fields the page requested.
    // The old implementation requested the label, so it receives the old one.
    const definition = getOperationAST(
      page.operation.query,
      page.operation.operationName
    )
    const faceGroupField = definition?.selectionSet.selections.find(
      selection =>
        selection.kind === Kind.FIELD && selection.name.value === 'faceGroup'
    )
    const requestedLabel =
      faceGroupField?.kind === Kind.FIELD &&
      faceGroupField.selectionSet?.selections.some(
        selection =>
          selection.kind === Kind.FIELD && selection.name.value === 'label'
      )

    observe.mockClear()
    await act(async () => {
      page.subscriber.next({
        data: {
          faceGroup: {
            __typename: 'FaceGroup',
            id: 'group-1',
            ...(requestedLabel ? { label: 'Alice' } : {}),
            imageFaces: Array.from(
              { length: 200 },
              (_, index) => makeFace(index + 200)
            ),
          },
        },
      })
      page.subscriber.complete()
    })

    await waitFor(() => {
      const result = cache.readQuery<SingleFaceGroupQuery>({
        query: SINGLE_FACE_GROUP,
        variables,
      })
      expect(result?.faceGroup.label).toBe('Bob')
      expect(result?.faceGroup.imageFaces).toHaveLength(400)
      expect(screen.getByRole('heading', { name: 'Bob' })).toBeInTheDocument()
      expect(observe).toHaveBeenCalled()
    })
    expect(requestedLabel).toBe(false)

    // Pagination still resumes with the next offset.
    await triggerIntersection()
    await waitFor(() => {
      expect(requests).toHaveLength(3)
      expect(screen.getByLabelText('Loading more media')).toBeInTheDocument()
    })
    expect(requests[2].operation.variables).toEqual({
      id: 'group-1',
      limit: 200,
      offset: 400,
    })

    await act(async () => {
      requests[2].subscriber.next({
        data: {
          faceGroup: {
            __typename: 'FaceGroup',
            id: 'group-1',
            imageFaces: [makeFace(400)],
          },
        },
      })
      requests[2].subscriber.complete()
    })

    await waitFor(() => {
      const result = cache.readQuery<SingleFaceGroupQuery>({
        query: SINGLE_FACE_GROUP,
        variables,
      })
      expect(result?.faceGroup.label).toBe('Bob')
      expect(result?.faceGroup.imageFaces).toHaveLength(401)
      expect(screen.queryByLabelText('Loading more media')).not.toBeInTheDocument()
    })

    await triggerIntersection()
    expect(requests).toHaveLength(3)
  } finally {
    unmount()
    client.stop()
    vi.unstubAllGlobals()
  }
})
