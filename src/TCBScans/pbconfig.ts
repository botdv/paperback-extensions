import { ContentRating, SourceIntents, type ExtensionInfo } from '@paperback/types'

export default {
  name: 'TCB Scans',
  description: 'Extensión para tcbonepiecechapters.com (One Piece, Jujutsu Kaisen y más).',
  version: '0.2.1',
  icon: 'icon.png',
  language: 'en',
  contentRating: ContentRating.EVERYONE,
  capabilities: [
    SourceIntents.CHAPTER_PROVIDING,
    SourceIntents.SEARCH_RESULT_PROVIDING,
    SourceIntents.DISCOVER_SECTION_PROVIDING,
    SourceIntents.CLOUDFLARE_BYPASS_PROVIDING,
  ],
  badges: [],
  developers: [{ name: 'David', github: 'https://github.com/botdv' }],
} satisfies ExtensionInfo
