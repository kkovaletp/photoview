import { useEffect, useState, useSyncExternalStore } from 'react'
import { initReactI18next } from 'react-i18next'
import { gql, type TypedDocumentNode } from '@apollo/client'
import { useApolloClient, useFragment, useLazyQuery } from '@apollo/client/react'
import i18n, {
  type i18n as I18n,
  type TFunction,
} from 'i18next'
import type * as mapboxgl from 'mapbox-gl/esm'
import { authToken, subscribeAuthToken } from './helpers/authentication'
import { isNil } from './helpers/utils'
import {
  LANGUAGE_TRANSLATION_TO_LOCALE,
  LANGUAGE_TRANSLATION_TO_MAPBOX_LOCALE,
} from './helpers/localeDisplayNames'
import {
  LocalizationUserPreferenceFragment,
  SiteTranslationQuery,
  SiteTranslationQueryVariables,
} from './__generated__/localization'
import { LanguageTranslation } from './__generated__/globalTypes'

export type TranslationFn = TFunction<'translation'>

type TranslationModule = {
  default: Record<string, unknown>
}

type TranslationModules = Record<
  string,
  () => Promise<TranslationModule>
>

/**
 * Vite requires a literal glob pattern so it can discover the lazy chunks
 * at build time.
 */
const translationModules = import.meta.glob<TranslationModule['default']>(
  './extractedTranslations/*/translation.json'
) as TranslationModules

/**
 * Match each browser preference completely before trying the next one.
 *
 * `availableLocales` comes from the Vite glob, not a second maintained list.
 */
export function resolveBrowserLocale(
  preferences: readonly string[],
  availableLocales: readonly string[]
): string {
  const available = new Map<string, string>()

  for (const code of availableLocales) {
    try {
      available.set(new Intl.Locale(code).toString().toLowerCase(), code)
    } catch {
      // Ignore a malformed bundle directory name.
    }
  }

  const lookup = (code: string): string | undefined =>
    available.get(code.toLowerCase())

  for (const preference of preferences) {
    try {
      const locale = new Intl.Locale(preference)

      // Try the complete tag, then the same tag without extensions.
      const exact = lookup(locale.toString()) ?? lookup(locale.baseName)
      if (exact) return exact

      if (locale.language === 'zh') {
        let chineseLocale: string

        if (locale.script === 'Hans') {
          chineseLocale = 'zh-CN'
        } else if (locale.script === 'Hant') {
          chineseLocale =
            locale.region === 'HK' || locale.region === 'MO'
              ? 'zh-HK'
              : 'zh-TW'
        } else if (locale.region === 'HK' || locale.region === 'MO') {
          chineseLocale = 'zh-HK'
        } else if (locale.region === 'TW') {
          chineseLocale = 'zh-TW'
        } else {
          chineseLocale = 'zh-CN'
        }

        const chineseMatch = lookup(chineseLocale)
        if (chineseMatch) return chineseMatch
      } else {
        const baseMatch = lookup(locale.language)
        if (baseMatch) return baseMatch
      }
    } catch {
      // Ignore malformed browser language tags.
    }
  }

  return lookup('en') ?? 'en'
}

export function browserLanguagePreferences(): readonly string[] {
  if (typeof navigator === 'undefined') return []

  if (navigator.languages?.length) return navigator.languages
  return navigator.language ? [navigator.language] : []
}

/**
 * Share in-flight imports and registered resources between effect runs.
 * The target parameter also allows tests to use an isolated i18next instance.
 */
export function createTranslationController(
  modules: TranslationModules,
  target: I18n
) {
  const loaders = new Map<string, () => Promise<TranslationModule>>()

  for (const [path, loader] of Object.entries(modules)) {
    const match =
      /^\.\/extractedTranslations\/([^/]+)\/translation\.json$/.exec(path)
    if (match) loaders.set(match[1], loader)
  }

  const pending = new Map<string, Promise<void>>()

  function loadBundle(locale: string): Promise<void> {
    if (target.hasResourceBundle(locale, 'translation')) {
      return Promise.resolve()
    }

    const existing = pending.get(locale)
    if (existing) return existing

    const loader = loaders.get(locale)
    if (!loader) {
      return Promise.reject(new Error(`No translation bundle for ${locale}`))
    }

    const work = loader()
      .then(module => {
        // Another consumer may have registered the bundle while it loaded.
        if (!target.hasResourceBundle(locale, 'translation')) {
          target.addResourceBundle(
            locale,
            'translation',
            module.default,
            true,
            true
          )
        }
      })
      .finally(() => {
        pending.delete(locale)
      })

    pending.set(locale, work)
    return work
  }

  async function apply(
    locale: string,
    isCurrent: () => boolean
  ): Promise<void> {
    const english = loadBundle('en')
    const selected = locale === 'en' ? english : loadBundle(locale)

    const [englishResult, selectedResult] = await Promise.allSettled([
      english,
      selected,
    ])

    if (!isCurrent()) return

    if (englishResult.status === 'rejected') {
      console.error('Failed to load English translation bundle', englishResult.reason)
    }

    if (locale !== 'en' && selectedResult.status === 'rejected') {
      console.error('Failed to load translation bundle', locale, selectedResult.reason)
    }

    const selectedLocale =
      selectedResult.status === 'fulfilled' ? locale : 'en'

    await target.changeLanguage(selectedLocale)
  }

  return {
    availableLocales: [...loaders.keys()],
    apply,
  }
}

const translations = createTranslationController(translationModules, i18n)
let localizationReady: Promise<unknown> = Promise.resolve()

export function setupLocalization(): void {
  localizationReady = i18n
    .use(initReactI18next)
    .init({
      lng: 'en',
      fallbackLng: 'en',
      returnNull: false,
      returnEmptyString: false,

      interpolation: {
        escapeValue: false,
      },

      react: {
        useSuspense: import.meta.env.PROD,
      },
    })
    .catch(err => {
      console.error('Failed to setup localization', err)
    })
}

const SITE_TRANSLATION: TypedDocumentNode<
  SiteTranslationQuery,
  SiteTranslationQueryVariables
> = gql`
  query siteTranslation {
    myUserPreferences {
      id
      language
    }
  }
`

const USER_PREFERENCE_LANGUAGE: TypedDocumentNode<
  LocalizationUserPreferenceFragment
> = gql`
  fragment LocalizationUserPreference on UserPreferences {
    id
    language
  }
`

type LanguageSaveListener = (token: string, preferenceId: string) => void

const languageSaveListeners = new Set<LanguageSaveListener>()

export function notifyLanguagePreferenceSaved(
  token: string,
  preferenceId: string
): void {
  for (const listener of languageSaveListeners) {
    listener(token, preferenceId)
  }
}

let map_language: LanguageTranslation | null = null

export const useLoadTranslations = (enabled = true) => {
  const client = useApolloClient()
  const [loadLang] = useLazyQuery(SITE_TRANSLATION, {
    fetchPolicy: 'no-cache',
  })
  const observedToken = useSyncExternalStore(
    subscribeAuthToken,
    authToken,
    () => undefined
  )
  const token = enabled ? observedToken : undefined

  const [account, setAccount] = useState<{
    token: string
    preferenceId: string
  } | null>(null)

  const preferenceId =
    token && account?.token === token ? account.preferenceId : null

  const preference = useFragment({
    fragment: USER_PREFERENCE_LANGUAGE,
    from: preferenceId
      ? { __typename: 'UserPreferences', id: preferenceId }
      : null,
  })

  useEffect(() => {
    setAccount(null)

    if (!enabled || !token || authToken() !== token) return

    const requestToken = token
    let cancelled = false
    let completed = false
    let generation = 0
    let retryDelay = 1000
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    const isCurrent = () =>
      !cancelled && authToken() === requestToken

    const onLanguageSaved: LanguageSaveListener = (
      savedToken,
      preferenceId
    ) => {
      if (!isCurrent() || savedToken !== requestToken) return

      // Ignore any preference request that started before this save.
      generation += 1
      completed = true

      if (retryTimer !== undefined) {
        clearTimeout(retryTimer)
        retryTimer = undefined
      }

      setAccount({ token: requestToken, preferenceId })
    }

    languageSaveListeners.add(onLanguageSaved)

    const requestPreferences = async (): Promise<void> => {
      if (!isCurrent() || completed) return

      const requestGeneration = generation

      try {
        const result = await loadLang({
          // Do not join a request that started under another account.
          context: { queryDeduplication: false },
        })

        if (!isCurrent() || requestGeneration !== generation) return
        if (result.error) throw result.error

        const userPreferences = result.data?.myUserPreferences
        if (!userPreferences) {
          throw new Error('User preferences were not returned')
        }

        // Publish only a response for the current account.
        client.cache.writeQuery({
          query: SITE_TRANSLATION,
          data: {
            __typename: 'Query',
            myUserPreferences: userPreferences,
          },
        })

        completed = true
        setAccount({
          token: requestToken,
          preferenceId: userPreferences.id,
        })
      } catch (error: unknown) {
        if (
          !isCurrent() ||
          completed ||
          requestGeneration !== generation
        ) {
          return
        }

        console.error('Failed to load user language', error)

        retryTimer = setTimeout(() => {
          retryTimer = undefined
          void requestPreferences()
        }, retryDelay)

        retryDelay = Math.min(retryDelay * 2, 30_000)
      }
    }

    void requestPreferences()

    return () => {
      cancelled = true
      languageSaveListeners.delete(onLanguageSaved)

      if (retryTimer !== undefined) {
        clearTimeout(retryTimer)
      }
    }
  }, [client, enabled, loadLang, token])

  const language =
    token && preferenceId && preference.complete
      ? preference.data.language
      : null

  useEffect(() => {
    if (!enabled) {
      map_language = null
      return
    }

    if (token ? authToken() !== token : Boolean(authToken())) return

    let cancelled = false
    map_language = isNil(language) ? null : language

    let locale: string
    if (!token) {
      locale = resolveBrowserLocale(
        browserLanguagePreferences(),
        translations.availableLocales
      )
    } else if (isNil(language)) {
      locale = 'en'
    } else {
      locale = LANGUAGE_TRANSLATION_TO_LOCALE[language] ?? 'en'
    }

    const isCurrent = () =>
      !cancelled && (token ? authToken() === token : !authToken())

    void localizationReady
      .then(() => {
        if (!isCurrent()) return
        return translations.apply(locale, isCurrent)
      })
      .catch((error: unknown) => {
        if (isCurrent()) {
          console.error('Failed to change application language', error)
        }
      })

    return () => {
      cancelled = true
    }
  }, [enabled, token, language])
}

export const SetMapLanguages = (map: mapboxgl.Map) => {
  const mapboxLocale = isNil(map_language)
    ? 'en'
    : (LANGUAGE_TRANSLATION_TO_MAPBOX_LOCALE[map_language] ?? 'en')
  map.setLanguage(mapboxLocale)
}
