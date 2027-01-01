// ░▒▓ THE STUDIO'S RULES FILE — one plain text file per Studio, read at every Make Video ▓▒░
// The owner, 8 Dec 12:00 (through Anorak), on the shrine: "only point at it, of course". The recording is never copied:
// the shrine takes a path on this PC (typed, voice-typed or pasted) and writes it here, and the video agent's build reads
// this file at every press: the recording's path, the stations he set in words, and his own notes. A Rules panel drawn in
// the scene shows the file and he types or voice-types into it, so the format forgives: one setting per line as
// "name: value", anything else is his notes.
//
//   <studio>/RULES.md                         (the studio folder: settings studioDir, default ~/oasis-studio)
//
//   recording: C:\Users\me\Videos\take 3.mkv  the recording, on this PC (quotes around it are fine)
//   pacing: tight                             a station by its name or label: a detail of it, on, off or auto
//   captions: punch
//   music: off
//   notes:                                    (optional) everything after this line is notes, even "name: value"
//   keep the thank-you at the end
//   no zoom on the whiteboard part
//
// Lines starting with # are comments. Names are the stations' keys or labels, any case ("Filler words", "fillers").
// A value it can't read is reported (not guessed) and the station stays as the scene's dial has it. The Upload station
// is never set from this file: a video leaves the machine only from its own station (Upload off unless he says).
// Pure: no file access here (studio-server.ts reads and writes the file).
import path from 'node:path'

import { STUDIO_STATIONS, stationValue, type StationValue, type StudioStation } from './studio-ids'

export const STUDIO_RULES_FILE = 'RULES.md'
/** Notes travel into the job message; past this they are cut (a page of notes is plenty for one video). */
export const STUDIO_NOTES_MAX = 4000
export const STUDIO_VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv)$/i

export interface StudioRules {
  /** The recording's path as written (checked by the server: a real video file on this PC), or null. */
  recording: string | null
  /** Stations set in words, each already a valid value of that station. */
  stations: Record<string, StationValue>
  /** His notes, line by line, as written (comments and settings left out). */
  notes: string[]
  /** Lines that looked like a setting but could not be read: "pacing: very fast (not one of tight, natural, relaxed)". */
  unread: string[]
}

const NAME_ALIASES: Record<string, string> = { recording: 'recording', clip: 'recording', video: 'recording', file: 'recording', path: 'recording', take: 'recording', notes: 'notes', note: 'notes' }
// The recording line's names, exactly as studio_job.py reads them (rules_recording): no other spelling points at a file.
const RECORDING_NAME = /^(recording|clip|video|file|path|take)$/i

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

/** The station a written name means: its key or its label, any case or spacing ("Filler words", "filler-words", "fillers"). */
export function stationNamed(name: string): StudioStation | null {
  const n = squash(name)
  if (!n) return null
  return STUDIO_STATIONS.find(s => squash(s.key) === n || squash(s.label) === n) ?? null
}

/** A written value for a station -> its valid value, or null when it is none of them. */
export function stationWritten(station: StudioStation, written: string): StationValue | null {
  const v = written.trim().toLowerCase().replace(/\s+/g, '-').replace(/[.!]+$/, '')
  if (!v) return null
  if (v === 'auto' || v === 'off' || v === 'on') return stationValue(station, v)
  const asked = v.startsWith('on:') ? v : `on:${v}`
  const got = stationValue(station, asked)
  return got === asked ? got : null
}

/** The rules in a text (the file's contents). Never throws. */
export function parseStudioRules(text: unknown): StudioRules {
  const out: StudioRules = { recording: null, stations: {}, notes: [], unread: [] }
  let inNotes = false
  for (const raw of String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim()
    if (inNotes) { if (line || out.notes.length) out.notes.push(raw.trimEnd()); continue }
    if (!line || line.startsWith('#')) continue
    const m = /^([A-Za-z][A-Za-z0-9 _-]{0,30}?)\s*[:=]\s*(.*)$/.exec(line)
    let name = m ? (NAME_ALIASES[squash(m[1])] ?? null) : null
    if (m && name === 'recording' && !RECORDING_NAME.test(m[1].trim())) name = null
    if (m && name === 'notes' && !/^notes?$/i.test(m[1].trim())) name = null
    if (m && name === 'notes') {
      inNotes = true
      if (m[2].trim()) out.notes.push(m[2].trim())
      continue
    }
    if (m && name === 'recording') {   // the first one counts (studio_job.py reads the same line; withRecording sets it)
      if (out.recording === null) out.recording = m[2].trim().replace(/^["'`]+|["'`]+$/g, '').trim() || null
      continue
    }
    const station = m ? stationNamed(m[1]) : null
    if (m && station) {
      if (station.key === 'upload') { out.unread.push(`${m[1].trim()}: the ${station.label} station is only set at the station itself`); continue }   // never a note either
      const value = stationWritten(station, m[2])
      if (value) out.stations[station.key] = value
      else {
        out.unread.push(`${m[1].trim()}: ${m[2].trim()} (${station.label} takes ${['on', 'off', ...(station.noAuto ? [] : ['auto']), ...station.details].join(', ')})`)
        out.notes.push(raw.trimEnd())      // not a setting it can read, so it reaches the agent as his words
      }
      continue
    }
    out.notes.push(raw.trimEnd())          // a line that is no setting is his words
  }
  while (out.notes.length && !out.notes[out.notes.length - 1].trim()) out.notes.pop()
  return out
}

/**
 * The recording's path as the shrine may point at it: absolute, a video file's name, on this PC (no \\server\share and no
 * URL), with no control characters. -> the resolved path, or null. Whether it exists is the server's check.
 * On Windows: a drive letter then a slash, and no ':' after the drive (an NTFS stream, C:\v\a.txt:s.mp4), so never \\server\share
 * (the open would hand that server his NTLM credentials) nor \\?\C:\... (Merge Goat on 6053f17b). studio_job.py local_video_path
 * is the same rule at the door.
 */
export function localVideoPath(written: unknown, platform: NodeJS.Platform = process.platform): string | null {
  if (typeof written !== 'string') return null
  const p = written.trim().replace(/^["'`]+|["'`]+$/g, '').trim()
  if (!p || p.length > 1024 || /[\u0000-\u001f]/.test(p)) return null
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) return null                        // a URL
  const lib = platform === 'win32' ? path.win32 : path.posix
  if (platform === 'win32' ? !/^[a-zA-Z]:[\\/]/.test(p) || p.slice(2).includes(':') : !p.startsWith('/') || p.startsWith('//')) return null
  const full = lib.resolve(p)
  return STUDIO_VIDEO_EXT.test(full) ? full : null
}

/** The file's text with its recording line set to `p` (the first one replaced, else one added at the top); the rest as it was. */
export function withRecording(text: string, p: string): string {
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)
  let notesAt = lines.findIndex(l => /^\s*notes?\s*[:=]/i.test(l))
  if (notesAt < 0) notesAt = lines.length
  const at = lines.findIndex((l, i) => i < notesAt && /^\s*(recording|clip|video|file|path|take)\s*[:=]/i.test(l))
  const line = `recording: ${p}`
  if (at >= 0) lines[at] = line
  else lines.splice(lines[0]?.startsWith('#') ? 1 : 0, 0, line)
  return lines.join('\n').replace(/\n*$/, '\n')
}

/** A new Rules file: what each line means, and every station by name with what it takes. */
export function rulesTemplate(): string {
  return [
    '# The Studio\'s rules. The video agent reads this file at every Make Video.',
    '# One setting per line, "name: value". Anything else is your notes. Lines starting with # are comments.',
    'recording: ',
    ...STUDIO_STATIONS.filter(s => s.key !== 'upload').map(s => `# ${s.key}: ${['on', 'off', ...(s.noAuto ? [] : ['auto']), ...s.details].join(' | ')}`),
    'notes:',
    '',
  ].join('\n')
}
