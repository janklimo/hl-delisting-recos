export type Rec = '' | 'Delist' | 'Dec. Lev.' | 'Inc. Lev.' | 'List' | 'Pre-market' | 'New listing'

export type CutoffSpec = {
  kind: 'exp' | 'linear' | 'reverse_linear'
  start: number
  end: number
  steps: number
}

export type Row = {
  Symbol: string
  'HL Name': string
  'Max Lev. on HL': number
  Score: number
  Recommendation: Rec
  Tier: number
  'Lower Band': number
  'Upper Band': number
  Margin: number
  Strict: boolean
  'Rule Result'?: Rec
  Exemption?: '' | 'Pre-market' | 'New listing'
  'Days on HL'?: number | null
  'HL-only Score'?: number | null
  'Prev Score'?: number | null
  'Prev Recommendation'?: Rec | null
  [key: string]: string | number | boolean | null | undefined
}

export type Meta = {
  generated: string
  date: string
  hl_live_at: string
  market_cap_source: string
  full: boolean
  prev_date: string | null
  categories: Record<string, { max: number; metrics: Record<string, CutoffSpec> }>
  strict_boost: number
  new_listing_grace_days?: number
  bands: { lb: Record<string, number>; ub: Record<string, number> }
  delisted_on_hl: string[]
}

export type Payload = { meta: Meta; rows: Row[] }
