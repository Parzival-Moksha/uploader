// Forms sample templates (Architect, 16 Dec 2026): three ready-made forms for the Forms front door, each a different
// kind of form AND a different kind of world, so a visitor can see how a form becomes a place:
//   rsvp      Event RSVP        the garden hall (a bright hall of gates: pastel stone, rose-gold trim, a soft dawn, grass)
//   feedback  Course feedback   the altar walk (the older journey layout: a dirt path and one standing panel per question, sunny park)
//   quiz      Team check-in     the night arena (a hall of dark slate and cyan neon under an aurora, metal floor), scored in the page
//
// Like the showcase form, they are built on the server with no call to Google, and their Send button goes to the
// showcase address (spatial-submit answers it and keeps nothing). The quiz carries an answer key and is scored by
// plain comparison in spatial-submit: no Gemini, no other model, no outside call. (An answer key travels to the page
// with the world, as it does in the test world: this is a sample, not an exam.)
import type { GoogleFormSpatialSpec } from './google-form-spatial'
import { SHOWCASE_FORM_URL, SHOWCASE_RESPONSE_URL } from './forms-showcase'
import { DESERT_THEME, type HallTheme } from './google-form-hall'

export type FormsTemplateId = 'rsvp' | 'feedback' | 'quiz'
export const FORMS_TEMPLATE_IDS: readonly FormsTemplateId[] = ['rsvp', 'feedback', 'quiz']

export function isFormsTemplateId(value: unknown): value is FormsTemplateId {
  return typeof value === 'string' && (FORMS_TEMPLATE_IDS as readonly string[]).includes(value)
}

export interface FormsTemplate {
  id: FormsTemplateId
  /** The card's name and one line a person understands. */
  title: string
  blurb: string
  /** What the world looks like, in a few words: the card's second line. */
  look: string
  layout: 'hall' | 'journey'
  /** Only the hall layout wears a theme. */
  theme?: HallTheme
  /** The world's name and its sky and ground when the layout is the journey (the hall takes both from its theme). */
  skyBackgroundId?: string
  groundPresetId?: string
  /** Question label (or entry id) -> the right answer. Present for the quiz only. */
  answerKey?: Record<string, string | string[]>
  spec: () => GoogleFormSpatialSpec
}

const GARDEN_THEME: HallTheme = {
  stone: '#fff4f1',
  stucco: '#f6dfe0',
  trim: '#e9a3a0',
  stoneTexture: 'white-marble',
  stuccoTexture: 'pink-stucco',
  accents: ['#f472b6', '#fb923c', '#facc15', '#4ade80', '#38bdf8'],
  crystal: '#fbcfe8',
  skyBackgroundId: 'pastel_dawn',
  groundPresetId: 'grass',
  aisleTile: 'marble',
  edgeTile: 'cobble',
  ambient: { color: '#ffe8eb', intensity: 0.88 },
  sun: { color: '#fff3db', intensity: 1.35 },
  finishLight: { color: '#fda4af', intensity: 2.5 },
}

const ARENA_THEME: HallTheme = {
  stone: '#5b6478',
  stucco: '#2b3142',
  trim: '#22d3ee',
  stoneTexture: 'slate',
  stuccoTexture: 'slate',
  accents: ['#22d3ee', '#e879f9', '#a3e635', '#facc15', '#fb7185'],
  crystal: '#67e8f9',
  skyBackgroundId: 'aurora_night',
  groundPresetId: 'grass',
  aisleTile: 'concrete',
  edgeTile: 'metal',
  ambient: { color: '#c8e4ff', intensity: 0.88 },
  sun: { color: '#e2ecff', intensity: 1.3 },
  finishLight: { color: '#22d3ee', intensity: 3.4 },
}

let entry = 7100000
function nextEntry(): string { entry += 1; return `entry.${entry}` }

function rsvpSpec(): GoogleFormSpatialSpec {
  entry = 7100000
  return {
    title: 'Garden party RSVP',
    description: 'You are invited. Tell us you are coming.',
    formUrl: SHOWCASE_FORM_URL,
    responseUrl: SHOWCASE_RESPONSE_URL,
    fields: [
      { entryId: nextEntry(), label: 'What is your name?', type: 'text', inputKind: 'short', required: true },
      { entryId: nextEntry(), label: 'Will you be there?', type: 'select', options: ['Yes, count me in', 'Maybe', 'Sadly no'] },
      { entryId: nextEntry(), label: 'How many guests are you bringing?', type: 'slider', min: 0, max: 5, step: 1 },
      { entryId: nextEntry(), label: 'Anything we should cook around?', type: 'multiselect', options: ['Vegetarian', 'Vegan', 'Gluten-free', 'Nut allergy', 'Nothing'] },
      { entryId: nextEntry(), label: 'What time will you arrive?', type: 'text', inputKind: 'time' },
    ],
  }
}

function feedbackSpec(): GoogleFormSpatialSpec {
  entry = 7200000
  return {
    title: 'Course feedback',
    description: 'Five quick questions about the course. Walk the path.',
    formUrl: SHOWCASE_FORM_URL,
    responseUrl: SHOWCASE_RESPONSE_URL,
    fields: [
      { entryId: nextEntry(), label: 'How clear were the lessons?', type: 'slider', min: 1, max: 5, step: 1 },
      { entryId: nextEntry(), label: 'How good was the pace?', type: 'slider', min: 1, max: 5, step: 1 },
      { entryId: nextEntry(), label: 'Which part helped you most?', type: 'select', options: ['The lectures', 'The exercises', 'The discussions', 'The reading', 'Office hours'] },
      { entryId: nextEntry(), label: 'Where did you take the course?', type: 'select', options: ['On campus', 'Online', 'Both'] },
      { entryId: nextEntry(), label: 'What should we change?', type: 'text', inputKind: 'paragraph' },
    ],
  }
}

/** The quiz's questions and, beside each, the one right answer: the same list builds the gates and the key. */
const QUIZ_QUESTIONS: Array<{ label: string; options: string[]; answer: string }> = [
  { label: 'Which colour of hat means the standup is starting?', options: ['Red hat', 'Blue hat', 'Green hat'], answer: 'Blue hat' },
  { label: 'How long should a standup last?', options: ['5 minutes', '15 minutes', '45 minutes', 'An hour'], answer: '15 minutes' },
  { label: 'A teammate is blocked. What do you do first?', options: ['Wait and see', 'Offer help right away', 'Tell the manager'], answer: 'Offer help right away' },
  { label: 'Where do decisions get written down?', options: ['In the team notes', 'Only in chat', 'Nowhere'], answer: 'In the team notes' },
]

function quizSpec(): GoogleFormSpatialSpec {
  entry = 7300000
  return {
    title: 'Team check-in quiz',
    description: 'Four questions. Walk the arena, answer each gate, then press send for your score.',
    formUrl: SHOWCASE_FORM_URL,
    responseUrl: SHOWCASE_RESPONSE_URL,
    fields: QUIZ_QUESTIONS.map(question => ({ entryId: nextEntry(), label: question.label, type: 'select' as const, options: question.options })),
  }
}

export const FORMS_TEMPLATES: Record<FormsTemplateId, FormsTemplate> = {
  rsvp: {
    id: 'rsvp',
    title: 'Event RSVP',
    blurb: 'Who is coming, with how many, and what to cook.',
    look: 'Garden hall: pink marble gates, a soft dawn, grass.',
    layout: 'hall',
    theme: GARDEN_THEME,
    spec: rsvpSpec,
  },
  feedback: {
    id: 'feedback',
    title: 'Course feedback',
    blurb: 'Two ratings, two choices and a say-anything box.',
    look: 'Altar walk: a path through a sunny park, one panel each.',
    layout: 'journey',
    skyBackgroundId: 'sunny_vondelpark',
    groundPresetId: 'grass',
    spec: feedbackSpec,
  },
  quiz: {
    id: 'quiz',
    title: 'Team check-in quiz',
    blurb: 'Four questions, scored the moment you press send.',
    look: 'Night arena: slate gates lit cyan under an aurora.',
    layout: 'hall',
    theme: ARENA_THEME,
    answerKey: Object.fromEntries(QUIZ_QUESTIONS.map(question => [question.label, question.answer])),
    spec: quizSpec,
  },
}

export function formsTemplate(id: FormsTemplateId): FormsTemplate {
  return FORMS_TEMPLATES[id]
}

export { DESERT_THEME }
