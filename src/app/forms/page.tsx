import type { Metadata } from 'next'
import { FormsMaker } from './FormsMaker'

export const metadata: Metadata = {
  title: 'Google Form to 3D world',
  description: 'Paste a public Google Form link and walk through it as a lit 3D hall. Click your answers. Send them.',
}

export default function FormsPage() {
  return <FormsMaker />
}
