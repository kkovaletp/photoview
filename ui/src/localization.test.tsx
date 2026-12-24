import type { ReactNode } from 'react'
import {
  ApolloClient,
  ApolloLink,
  InMemoryCache,
  gql,
} from '@apollo/client'
import { ApolloProvider } from '@apollo/client/react'
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import i18n from 'i18next'
import { Observable } from 'rxjs'
import Cookies from 'js-cookie'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import UserPreferences from './Pages/SettingsPage/UserPreferences'
import {
  authToken,
  buildCookieOptions,
  clearTokenCookie,
  saveTokenCookie,
} from './helpers/authentication'
import {
  browserLanguagePreferences,
  createTranslationController,
  resolveBrowserLocale,
  useLoadTranslations,
} from './localization'
import { LanguageTranslation } from './__generated__/globalTypes'

const locales = ['en', 'fr', 'de', 'nl', 'zh-CN', 'zh-HK', 'zh-TW']

describe('browser locale matching', () => {
  test.each([
    [['fr-CA', 'de'], 'fr'],
    [['ko-KR', 'nl-BE'], 'nl'],
    [['not_a_locale', 'de-AT'], 'de'],
    [['ko-KR'], 'en'],
    [[], 'en'],
    [['FR-ca-u-ca-gregory'], 'fr'],
    [['zh-CN'], 'zh-CN'],
    [['zh-HK'], 'zh-HK'],
    [['zh-TW'], 'zh-TW'],
    [['zh-Hans-HK'], 'zh-CN'],
    [['zh-Hant-MO'], 'zh-HK'],
    [['zh-Hant-CN'], 'zh-TW'],
    [['zh-MO'], 'zh-HK'],
    [['zh-TW-u-nu-hanidec'], 'zh-TW'],
    [['zh'], 'zh-CN'],
  ])('matches %j to %s', (preferences, expected) => {
    expect(resolveBrowserLocale(preferences, locales)).toBe(expected)
  })

  test('uses navigator.language when navigator.languages is empty', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([])
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('nl-BE')

    expect(browserLanguagePreferences()).toEqual(['nl-BE'])
  })
})

describe('translation controller', () => {
  test('loads English fallback and reuses registered bundles', async () => {
    const target = i18n.createInstance()
    await target.init({ lng: 'en', fallbackLng: 'en' })

    const en = vi.fn(async () => ({
      default: {
        album_filter: {
          only_favorites: 'English fallback',
        },
      },
    }))
    const fr = vi.fn(async () => ({
      default: {
        album: {
          breadcrumb_aria_label: 'French breadcrumb',
        },
      },
    }))

    const controller = createTranslationController(
      {
        './extractedTranslations/en/translation.json': en,
        './extractedTranslations/fr/translation.json': fr,
      },
      target
    )

    await controller.apply('fr', () => true)
    await controller.apply('fr', () => true)

    expect(target.language).toBe('fr')
    expect(target.t('album.breadcrumb_aria_label')).toBe('French breadcrumb')
    expect(target.t('album_filter.only_favorites')).toBe('English fallback')
    expect(en).toHaveBeenCalledOnce()
    expect(fr).toHaveBeenCalledOnce()
  })

  test('falls back to English when the selected import fails', async () => {
    const target = i18n.createInstance()
    await target.init({ lng: 'en', fallbackLng: 'en' })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { })

    try {
      const controller = createTranslationController(
        {
          './extractedTranslations/en/translation.json': async () => ({
            default: {
              album: {
                breadcrumb_aria_label: 'English breadcrumb',
              },
            },
          }),
          './extractedTranslations/fr/translation.json': async () => {
            throw new Error('chunk unavailable')
          },
        },
        target
      )

      await controller.apply('fr', () => true)

      expect(target.language).toBe('en')
      expect(target.t('album.breadcrumb_aria_label')).toBe('English breadcrumb')
    } finally {
      errorSpy.mockRestore()
    }
  })

  test('does not apply a delayed bundle after its session becomes stale', async () => {
    const target = i18n.createInstance()
    await target.init({ lng: 'en', fallbackLng: 'en' })

    let finishFrench!: (value: {
      default: Record<string, unknown>
    }) => void
    const french = new Promise<{
      default: Record<string, unknown>
    }>(resolve => {
      finishFrench = resolve
    })

    const controller = createTranslationController(
      {
        './extractedTranslations/en/translation.json': async () => ({
          default: {},
        }),
        './extractedTranslations/fr/translation.json': () => french,
        './extractedTranslations/de/translation.json': async () => ({
          default: {},
        }),
      },
      target
    )

    let frenchIsCurrent = true
    const oldRequest = controller.apply('fr', () => frenchIsCurrent)

    frenchIsCurrent = false
    await controller.apply('de', () => true)
    finishFrench({ default: {} })
    await oldRequest

    expect(target.language).toBe('de')
  })

  test('keeps inline defaults usable when English and selected imports fail', async () => {
    const target = i18n.createInstance()
    await target.init({ lng: 'en', fallbackLng: 'en' })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { })

    try {
      const controller = createTranslationController(
        {
          './extractedTranslations/en/translation.json': async () => {
            throw new Error('English chunk unavailable')
          },
          './extractedTranslations/fr/translation.json': async () => {
            throw new Error('French chunk unavailable')
          },
        },
        target
      )

      await controller.apply('fr', () => true)

      expect(target.language).toBe('en')
      expect(
        target.t('login_page.welcome', {
          defaultValue: 'Inline welcome',
        })
      ).toBe('Inline welcome')
      expect(errorSpy).toHaveBeenCalled()
    } finally {
      errorSpy.mockRestore()
    }
  })
})

const SITE_TRANSLATION = gql`
  query siteTranslation {
    myUserPreferences {
      id
      language
    }
  }
`

function clientFor(
  requests: string[],
  language: LanguageTranslation | null = null
) {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: new ApolloLink(
      operation =>
        new Observable(observer => {
          requests.push(operation.operationName ?? '<anonymous>')
          observer.next({
            data: {
              myUserPreferences: {
                __typename: 'UserPreferences',
                id: '1',
                language,
              },
            },
          })
          observer.complete()
        })
    ),
  })
}

describe('useLoadTranslations', () => {
  beforeEach(() => {
    clearTokenCookie()
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-CA', 'de'])
  })

  afterEach(async () => {
    cleanup()
    clearTokenCookie()
    vi.restoreAllMocks()
    await i18n.changeLanguage('en')
  })

  test('loads the browser locale without querying account preferences', async () => {
    const requests: string[] = []
    const client = clientFor(requests)

    renderHook(() => useLoadTranslations(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ApolloProvider client={client}>{children}</ApolloProvider>
      ),
    })

    await waitFor(() => expect(i18n.language).toBe('fr'))
    expect(i18n.t('login_page.welcome')).toBe('Bienvenue sur Photoview')
    expect(requests).not.toContain('siteTranslation')
  })

  test('uses and observes the account preference instead of the browser', async () => {
    saveTokenCookie('account-token')
    const requests: string[] = []
    const client = clientFor(requests, LanguageTranslation.German)

    renderHook(() => useLoadTranslations(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ApolloProvider client={client}>{children}</ApolloProvider>
      ),
    })

    await waitFor(() => expect(i18n.language).toBe('de'))
    expect(requests).toContain('siteTranslation')

    act(() => {
      client.cache.writeQuery({
        query: SITE_TRANSLATION,
        data: {
          myUserPreferences: {
            __typename: 'UserPreferences',
            id: '1',
            language: LanguageTranslation.Dutch,
          },
        },
      })
    })

    await waitFor(() => expect(i18n.language).toBe('nl'))
  })

  test('does not request preferences while disabled for logout', async () => {
    saveTokenCookie('account-token')
    const requests: string[] = []
    const client = clientFor(requests)

    renderHook(() => useLoadTranslations(false), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ApolloProvider client={client}>{children}</ApolloProvider>
      ),
    })

    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })

    expect(requests).not.toContain('siteTranslation')
  })

  test.each([
    [['fr-CA', 'de'], 'fr'],
    [['ko-KR'], 'en'],
  ])(
    'selects %s as browser preferences after the account token is cleared',
    async (preferences, expectedLocale) => {
      vi.spyOn(navigator, 'languages', 'get').mockReturnValue(preferences)
      saveTokenCookie('account-token')

      const requests: string[] = []
      const client = clientFor(requests, LanguageTranslation.German)

      renderHook(() => useLoadTranslations(), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <ApolloProvider client={client}>{children}</ApolloProvider>
        ),
      })

      await waitFor(() => expect(i18n.language).toBe('de'))
      expect(requests.filter(name => name === 'siteTranslation')).toHaveLength(1)

      act(() => {
        clearTokenCookie()
      })

      await waitFor(() => expect(i18n.language).toBe(expectedLocale))
      expect(requests.filter(name => name === 'siteTranslation')).toHaveLength(1)
    }
  )

  test('selects the browser locale after the logout hook is re-enabled', async () => {
    saveTokenCookie('account-token')

    const requests: string[] = []
    const client = clientFor(requests, LanguageTranslation.German)

    const { rerender } = renderHook(
      ({ enabled }) => useLoadTranslations(enabled),
      {
        initialProps: { enabled: true },
        wrapper: ({ children }: { children: ReactNode }) => (
          <ApolloProvider client={client}>{children}</ApolloProvider>
        ),
      }
    )

    await waitFor(() => expect(i18n.language).toBe('de'))

    rerender({ enabled: false })
    act(() => {
      clearTokenCookie()
    })
    rerender({ enabled: true })

    await waitFor(() => expect(i18n.language).toBe('fr'))
    expect(requests.filter(name => name === 'siteTranslation')).toHaveLength(1)
  })

  test('uses English until the new account preference arrives', async () => {
    saveTokenCookie('account-a')

    const requests: string[] = []
    let finishAccountB: (() => void) | undefined

    const client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink(
        () =>
          new Observable(observer => {
            const requestToken = authToken()
            requests.push(requestToken ?? 'guest')

            const finish = (
              id: string,
              language: LanguageTranslation
            ) => {
              observer.next({
                data: {
                  myUserPreferences: {
                    __typename: 'UserPreferences',
                    id,
                    language,
                  },
                },
              })
              observer.complete()
            }

            if (requestToken === 'account-a') {
              finish('a', LanguageTranslation.German)
            } else if (requestToken === 'account-b') {
              finishAccountB = () => finish('b', LanguageTranslation.Dutch)
            }
          })
      ),
    })

    renderHook(() => useLoadTranslations(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ApolloProvider client={client}>{children}</ApolloProvider>
      ),
    })

    await waitFor(() => expect(i18n.language).toBe('de'))
    const changeLanguage = vi.spyOn(i18n, 'changeLanguage')

    act(() => {
      saveTokenCookie('account-b')
    })

    await waitFor(() => expect(finishAccountB).toBeDefined())
    await waitFor(() => expect(i18n.language).toBe('en'))
    expect(changeLanguage).not.toHaveBeenCalledWith('de')

    await act(async () => {
      finishAccountB?.()
    })

    await waitFor(() => expect(i18n.language).toBe('nl'))
    expect(requests).toEqual(['account-a', 'account-b'])
  })

  test('ignores a delayed preference response from the previous account', async () => {
    saveTokenCookie('account-a')

    const replies = new Map<string, () => void>()
    const client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink(
        () =>
          new Observable(observer => {
            const requestToken = authToken()
            if (!requestToken) return

            replies.set(requestToken, () => {
              observer.next({
                data: {
                  myUserPreferences: {
                    __typename: 'UserPreferences',
                    id: requestToken,
                    language:
                      requestToken === 'account-a'
                        ? LanguageTranslation.Dutch
                        : LanguageTranslation.German,
                  },
                },
              })
              observer.complete()
            })
          })
      ),
    })

    renderHook(() => useLoadTranslations(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ApolloProvider client={client}>{children}</ApolloProvider>
      ),
    })

    await waitFor(() => expect(replies.has('account-a')).toBe(true))

    act(() => {
      saveTokenCookie('account-b')
    })

    await waitFor(() => expect(replies.has('account-b')).toBe(true))

    await act(async () => {
      replies.get('account-b')?.()
    })
    await waitFor(() => expect(i18n.language).toBe('de'))

    await act(async () => {
      replies.get('account-a')?.()
    })
    expect(i18n.language).toBe('de')
  })

  test('selects the browser locale after an external cookie removal', async () => {
    saveTokenCookie('account-token')

    const requests: string[] = []
    const client = clientFor(requests, LanguageTranslation.German)

    renderHook(() => useLoadTranslations(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ApolloProvider client={client}>{children}</ApolloProvider>
      ),
    })

    await waitFor(() => expect(i18n.language).toBe('de'))
    expect(authToken()).toBe('account-token')

    act(() => {
      // Simulate cookie removal without notifying this tab's listeners.
      Cookies.remove('[REDACTED]', buildCookieOptions())
      expect(authToken()).toBeUndefined()
      window.dispatchEvent(new Event('focus'))
    })

    await waitFor(() => expect(i18n.language).toBe('fr'))
    expect(requests.filter(name => name === 'siteTranslation')).toHaveLength(1)
  })

  test('retries a failed preference request and observes later updates', async () => {
    saveTokenCookie('account-token')
    vi.spyOn(console, 'error').mockImplementation(() => { })

    let attempts = 0

    const client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink(
        () =>
          new Observable(observer => {
            attempts += 1

            if (attempts === 1) {
              observer.error(new Error('Temporary preference failure'))
              return
            }

            observer.next({
              data: {
                myUserPreferences: {
                  __typename: 'UserPreferences',
                  id: '1',
                  language: LanguageTranslation.German,
                },
              },
            })
            observer.complete()
          })
      ),
    })

    renderHook(() => useLoadTranslations(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ApolloProvider client={client}>{children}</ApolloProvider>
      ),
    })

    await waitFor(() => expect(i18n.language).toBe('de'), {
      timeout: 4000,
    })
    expect(attempts).toBe(2)

    act(() => {
      client.cache.writeQuery({
        query: SITE_TRANSLATION,
        data: {
          myUserPreferences: {
            __typename: 'UserPreferences',
            id: '1',
            language: LanguageTranslation.Dutch,
          },
        },
      })
    })

    await waitFor(() => expect(i18n.language).toBe('nl'))
  })

  test('keeps a successful Settings save when an older retry returns', async () => {
    saveTokenCookie('account-token')
    vi.spyOn(console, 'error').mockImplementation(() => { })

    let attempts = 0
    let finishRetry: (() => void) | undefined

    const client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink(
        operation =>
          new Observable(observer => {
            if (operation.operationName === 'siteTranslation') {
              attempts += 1

              if (attempts === 1) {
                observer.error(new Error('Temporary preference failure'))
                return
              }

              finishRetry = () => {
                observer.next({
                  data: {
                    myUserPreferences: {
                      __typename: 'UserPreferences',
                      id: '1',
                      language: LanguageTranslation.German,
                    },
                  },
                })
                observer.complete()
              }
              return
            }

            if (operation.operationName === 'myUserPreferences') {
              observer.next({
                data: {
                  myUserPreferences: {
                    __typename: 'UserPreferences',
                    id: '1',
                    language: LanguageTranslation.English,
                  },
                },
              })
              observer.complete()
              return
            }

            if (operation.operationName === 'changeUserPreferences') {
              observer.next({
                data: {
                  changeUserPreferences: {
                    __typename: 'UserPreferences',
                    id: '1',
                    language: LanguageTranslation.Dutch,
                  },
                },
              })
              observer.complete()
              return
            }

            observer.error(new Error('Unexpected operation'))
          })
      ),
    })

    const LanguageLoader = () => {
      useLoadTranslations()
      return null
    }

    const user = userEvent.setup()

    render(
      <ApolloProvider client={client}>
        <MemoryRouter>
          <LanguageLoader />
          <UserPreferences />
        </MemoryRouter>
      </ApolloProvider>
    )

    const languageSelect = await screen.findByRole('combobox', {
      name: /Website language/i,
    })

    await waitFor(() =>
      expect(languageSelect).toHaveValue(LanguageTranslation.English)
    )
    await waitFor(() => expect(finishRetry).toBeDefined(), {
      timeout: 4000,
    })

    await user.selectOptions(languageSelect, LanguageTranslation.Dutch)
    await waitFor(() => expect(i18n.language).toBe('nl'))

    await act(async () => {
      finishRetry?.()
    })

    expect(i18n.language).toBe('nl')
    expect(
      client.cache.readQuery<{ myUserPreferences: { language: LanguageTranslation } }>({
        query: SITE_TRANSLATION,
      })?.myUserPreferences.language
    ).toBe(LanguageTranslation.Dutch)
  })
})
