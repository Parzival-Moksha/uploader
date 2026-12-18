// The built-in showcase form (Architect, 15 Dec 2026): a visitor at the Forms front door often has no Google Form link
// at hand, so the paste dialog offers "Try a showcase form". It is a fixed list of questions, one of every kind a hall
// can show, built on the server with no call to Google: instant, and it cannot break. Its Send button goes nowhere
// (spatial-submit answers "showcase" for this response address and keeps nothing).
//
// Not offered here: grids (Google's rows-and-columns questions) and file uploads; a hall cannot answer them.
import type { GoogleFormSpatialSpec } from './google-form-spatial'

export const SHOWCASE_FORM_URL = 'https://docs.google.com/forms/d/e/oasis-showcase/viewform'
export const SHOWCASE_RESPONSE_URL = 'https://docs.google.com/forms/d/e/oasis-showcase/formResponse'
export const SHOWCASE_FORM_TITLE = 'Showcase form'

/** True for the address the showcase's Send button posts to: nothing is sent and nothing is kept. */
export function isShowcaseResponseUrl(value: unknown): boolean {
  return typeof value === 'string' && value.trim() === SHOWCASE_RESPONSE_URL
}

export const SHOWCASE_SEND_MESSAGE = 'This is the showcase form, so nothing was sent anywhere. Paste your own Google Form to collect real answers.'

export function showcaseFormSpec(): GoogleFormSpatialSpec {
  return {
    title: SHOWCASE_FORM_TITLE,
    description: 'One of every kind of question a Forms Hall can show.',
    formUrl: SHOWCASE_FORM_URL,
    responseUrl: SHOWCASE_RESPONSE_URL,
    fields: [
      { entryId: 'entry.7000001', label: 'Short answer: what should we call you?', type: 'text', inputKind: 'short', required: true },
      { entryId: 'entry.7000002', label: 'Long answer: tell us what you are building', type: 'text', inputKind: 'paragraph' },
      { entryId: 'entry.7000003', label: 'Single choice: how will you share your form?', type: 'select', options: ['A link in chat', 'A QR code on a poster', 'In class', 'On social media'] },
      { entryId: 'entry.7000004', label: 'Dropdown: where are you joining from?', type: 'select', options: ['Africa', 'Asia', 'Europe', 'North America', 'Oceania', 'South America'] },
      { entryId: 'entry.7000005', label: 'Checkboxes: what do you want to collect?', type: 'multiselect', options: ['Feedback', 'Sign-ups', 'Quiz answers', 'Event RSVPs', 'Ideas'] },
      { entryId: 'entry.7000006', label: 'Scale: how much do you like walking through forms?', type: 'slider', min: 1, max: 5, step: 1 },
      { entryId: 'entry.7000007', label: 'Date: when is your event?', type: 'text', inputKind: 'date' },
      { entryId: 'entry.7000008', label: 'Time: what time does it start?', type: 'text', inputKind: 'time' },
    ],
  }
}
