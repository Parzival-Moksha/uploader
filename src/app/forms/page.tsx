import type { Metadata } from 'next'
import { buildMetadataIcons } from '@/lib/favicons'
import { FormsMaker } from './FormsMaker'

export const metadata: Metadata = {
  title: 'Google Form to 3D world',
  description: 'Paste a public Google Form link and walk through it as a lit 3D hall. Click your answers. Send them.',
  icons: buildMetadataIcons('forms'),
}

export default function FormsPage() {
  return <FormsMaker />
}
