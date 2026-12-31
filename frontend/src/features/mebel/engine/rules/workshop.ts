import type { ConstructionDefaults, SlideType } from '../model'

/**
 * The numbers the drawings follow, in two sets. A job marked "Kesildi" stays on the set it was cut
 * by, so its drawings still match the boards; every other project is drawn by the newest one.
 *
 *  1 — as drawn until 2026-12-31;
 *  2 — as the hardware makers' own sheets have it (Boyard, Hettich, GTV, FGV, Accuride, Samet, Blum).
 */
export type RulesNumber = 1 | 2
export const RULES: RulesNumber = 2

/** The set a project is drawn by. A cut job with no number was cut before the sets had one, or from a
 *  page opened before that. */
export function rulesOf({ cut, number }: { cut: boolean; number?: number | null }): RulesNumber {
  return cut && (number ?? 1) < 2 ? 1 : RULES
}

/** A cabinet's settings with its overrides on top, and the set of rules it is drawn by (the newest unless said). */
export type CabinetSettings = ConstructionDefaults & { rules?: RulesNumber }

export const SLIDE_LENGTHS = [550, 500, 450, 400, 350, 300, 250] as const
export type SlideLength = (typeof SLIDE_LENGTHS)[number]

export const SLIDE_TYPES = ['ball45', 'ball35', 'roller11', 'roller15'] as const satisfies readonly SlideType[]
/** How much narrower than the cabinet's inside a drawer box can be made, both sides together. */
export const SLIDE_NARROWER = [24, 25, 26, 27] as const
export const GROOVE_WIDTHS = [3.2, 4, 4.5, 5] as const

/** A ball slide is screwed to the box along its own middle: at Accuride's height (31.8), or in the
 *  middle of a side too low for that, never lower than half the slide. */
const BALL_LINE = 32
const LOW_SIDE = 60
const ball = (half: number) => (sideHeight: number) => (sideHeight < LOW_SIDE ? Math.max(sideHeight / 2, half) : BALL_LINE)
/** A roller slide carries the box from below: its line is measured from the box's underside, HDF included. */
const roller = (aboveUnderside: number) => (_: number, hdf: number) => aboveUnderside - hdf
const ROLLER_HOLES: Record<SlideLength, number[]> = {
  250: [37, 229], 300: [37, 165, 261], 350: [37, 165, 261], 400: [37, 165, 261],
  450: [37, 165, 261, 389], 500: [37, 165, 261, 389], 550: [37, 165, 261, 389],
}

/** The groove's width when the workshop sets none: the cutter's, with room for the sheet. */
export const grooveFor = (hdf: number) => (hdf > 3 ? 5 : 4)

interface Slide {
  narrower: (typeof SLIDE_NARROWER)[number]
  /** The screw line above the lower edge of a box side this high, over an HDF bottom this thick. */
  line(sideHeight: number, hdf: number): number
  /** Its other half is screwed to the box side on the same line. */
  onBox: boolean
  /** The cabinet's screws, from its front edge: only the holes the makers' slides share. */
  holes: Record<SlideLength, number[]>
}
const SLIDES: Record<SlideType, Slide> = {
  ball45: {
    narrower: 26, line: ball(23), onBox: true,
    holes: {
      250: [37], 300: [37, 261], 350: [37, 261], 400: [37, 261], 450: [37, 261, 389], 500: [37, 261], 550: [37, 261, 389],
    },
  },
  // its makers share no hole but the first: the rest is drilled through the slide
  ball35: { narrower: 26, line: ball(18), onBox: true, holes: { 250: [37], 300: [37], 350: [37], 400: [37], 450: [37], 500: [37], 550: [37] } },
  roller11: { narrower: 25, line: roller(11), onBox: false, holes: ROLLER_HOLES },
  roller15: { narrower: 25, line: roller(15), onBox: false, holes: ROLLER_HOLES },
}
/** What a slide type makes the box narrower by, unless the workshop sets another number. */
export const slideNarrower = (type: SlideType) => SLIDES[type].narrower

/** What the drawings need of the rules, for one cabinet's settings. */
export interface WorkshopRules {
  /** Depth of a confirmat's pilot in a panel's end. */
  pilot: number
  hingeCup: number
  /** Width of the groove an HDF back sits in. */
  groove: number
  /** What the sheet needs over its own thickness to go into it. */
  groovePlay: number
  /** How much narrower than the cabinet's inside a drawer box is. */
  narrower: number
  /** How far a box's front stands behind the cabinet's front edge. */
  boxSetback: number
  /** The slide's screw line on the cabinet, above the lower edge of a box side this high. */
  slideLine(sideHeight: number): number
  /** The slide's screws on the cabinet, from its front edge. */
  slideHoles(length: SlideLength): number[]
  /** The slide's other half is screwed to the box side on the same line. */
  lineOnBox: boolean
  /** The least a drawer box's confirmats keep from its top and bottom edge. */
  boxEdge: number
  /** A box wider than this needs its bottom held; null: judged by the cabinet's width. */
  wideBox: number | null
  /** What the hardware list calls the slides; null: by their length only. */
  slideName: SlideType | null
}

/** Set 1. The box stood 2 mm back and the first screw 37 mm behind it. */
const before = (d: ConstructionDefaults): WorkshopRules => ({
  pilot: 60, hingeCup: 12, groove: d.back.thickness, groovePlay: 0, narrower: 25, boxSetback: 2,
  slideLine: () => 8,
  slideHoles: (length) => [2 + 37, 2 + length / 2, 2 + length - 37],
  lineOnBox: false, boxEdge: 0, wideBox: null, slideName: null,
})

export function workshopRules(d: CabinetSettings): WorkshopRules {
  if ((d.rules ?? RULES) === 1) return before(d)
  // a stored value that is none of those offered counts as not chosen
  const type = SLIDE_TYPES.find((t) => t === d.slide?.type) ?? 'ball45'
  const slide = SLIDES[type]
  const hdf = d.back.thickness
  return {
    pilot: 40,
    hingeCup: 13,
    groove: GROOVE_WIDTHS.find((w) => w === d.back.grooveWidth) ?? grooveFor(hdf),
    groovePlay: 0.5,
    narrower: SLIDE_NARROWER.find((n) => n === d.slide?.narrower) ?? slide.narrower,
    boxSetback: 0,
    slideLine: (sideHeight) => slide.line(sideHeight, hdf),
    slideHoles: (length) => slide.holes[length],
    lineOnBox: slide.onBox,
    boxEdge: 25,
    wideBox: 600,
    slideName: type,
  }
}
