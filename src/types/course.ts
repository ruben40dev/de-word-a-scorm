export type SplitMode = 'smart' | 'h1' | 'h1-h2'

export type ScormVersion = '1.2' | '2004'

export type CompletionRule = 'reading' | 'quiz' | 'hybrid'

export type ScormThemePreset =
  | 'google-clean'
  | 'moodle-boost'
  | 'editorial-academic'
  | 'dark-tech'
  | 'custom'

export type BlockKind =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'table'
  | 'image'
  | 'quote'
  | 'callout'
  | 'carousel'
  | 'accordion'
  | 'tabs'
  | 'flashcards'
  | 'timeline'
  | 'media'

export interface InteractiveItem {
  id: string
  title: string
  body: string
  badge?: string
  imageSrc?: string
  imageAlt?: string
}

export type TextAlign = 'left' | 'center' | 'right' | 'justify'

export type TableStyleVariant = 'bordered' | 'striped' | 'minimal' | 'compact'

export type TableAlignment = 'left' | 'center' | 'right' | 'full'

export type ImageSizePreset = 'sm' | 'md' | 'full'

export type FontSizePreset = 'sm' | 'base' | 'lg' | 'xl'

export type MediaKind = 'image' | 'audio' | 'video'

export interface ContentBlock {
  id: string
  kind: BlockKind
  level?: 1 | 2 | 3
  html: string
  text: string
  wordCount: number
  imageSrc?: string
  imageAlt?: string
  imageSize?: ImageSizePreset
  textAlign?: TextAlign
  fontSize?: FontSizePreset
  tableStyle?: TableStyleVariant
  tableAlign?: TableAlignment
  tableCellAlign?: 'left' | 'center' | 'right'
  items?: InteractiveItem[]
  mediaKind?: MediaKind
  mediaSrc?: string
  mediaTitle?: string
  mediaCaption?: string
  calloutVariant?: 'info' | 'tip' | 'warning'
  pageBreakBefore?: boolean
  splitCandidate?: boolean
  splitReason?: string
}

export type QuizQuestionType = 'single' | 'multiple' | 'boolean' | 'matching'

export interface QuizOption {
  id: string
  text: string
  correct: boolean
}

export interface MatchingPair {
  id: string
  left: string
  right: string
}

export interface QuizQuestion {
  id: string
  type: QuizQuestionType
  prompt: string
  options: QuizOption[]
  pairs?: MatchingPair[]
  explanation?: string
}

export interface CourseSection {
  id: string
  title: string
  blocks: ContentBlock[]
  quiz: QuizQuestion[]
  wordCount: number
  estimatedMinutes: number
  autoReason?: string
}

export interface ScormSettings {
  version: ScormVersion
  completionRule: CompletionRule
  passingScore: number
  showToc: boolean
  showProgress: boolean
  bookmarking: boolean
  accentStyle: 'dual' | 'moodle' | 'word'
  themePreset: ScormThemePreset
  customCss: string
  customCssName?: string
}

export interface CourseProject {
  id: string
  title: string
  sourceFileName: string
  isSample: boolean
  splitMode: SplitMode
  allBlocks: ContentBlock[]
  sections: CourseSection[]
  settings: ScormSettings
  createdAt: number
  updatedAt: number
}

export interface CmiLogEntry {
  id: string
  timestamp: string
  method: string
  key?: string
  value?: string
  result: string
  statusType: 'info' | 'write' | 'success' | 'warn'
}

export interface SimulatorSnapshot {
  initialized: boolean
  terminated: boolean
  completionStatus: string
  successStatus: string
  scoreRaw: string
  location: string
  visitedCount: number
  totalSections: number
  suspendData: string
}
