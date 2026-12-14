import type { Measure } from './study-measurements'
import type { Protocol, Slot } from './study-model'
import type { TrialResult } from './submit'
import type { LoadedTrack } from './tracks'

export type MasterTrack = { track_id: string; slots: Record<Slot, { id: string; sha256: string }> }
const slots: Slot[] = ['A', 'B', 'C']
const songs = ['song1', 'song2', 'song3']

export function masterPlan(protocol: Protocol, count: number | undefined, template: string[]) {
  const { audio } = protocol
  const tracks = audio.tracks
  const pilot = protocol.pilot === 'repeat-2-tone-v1'
  const blocks = pilot ? [...songs, 'repeat1', 'repeat2'] : songs
  if (protocol.schema_version !== 3 || audio.mode !== 'masters' || audio.revision !== 'masters-202612-v1' ||
      audio.processing !== 'pcm-unchanged' || audio.gain !== 1 || !tracks || tracks.length !== blocks.length ||
      count !== songs.length || !songs.every(id => tracks.slice(0, 3).some(t => t.track_id === id))) {
    throw new Error('Unsupported audio plan.')
  }
  const originals = tracks.slice(0, 3)
  const assets = originals.flatMap(t => slots.map(s => t.slots[s]))
  if (assets.some(a => !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(a.id) || !/^[a-f0-9]{64}$/.test(a.sha256)) ||
      new Set(assets.map(a => a.id)).size !== assets.length || new Set(assets.map(a => a.sha256)).size !== assets.length) {
    throw new Error('Invalid audio assignment.')
  }
  if (pilot) {
    const signature = (t: MasterTrack) => slots.map(s => t.slots[s].id + ':' + t.slots[s].sha256).sort().join(',')
    const first = originals.map(signature)
    const repeats = tracks.slice(3).map(signature)
    if (tracks[3].track_id !== 'repeat1' || tracks[4].track_id !== 'repeat2' ||
        repeats[0] === first[2] || repeats[0] === repeats[1] || !repeats.every(s => first.includes(s))) {
      throw new Error('Invalid repeat assignment.')
    }
  }
  // The questionnaire is in canonical order, independent of presentation order.
  const start = template.indexOf('loudness_A')
  const end = template.indexOf('genres')
  if (start < 0 || end <= start) throw new Error('Missing listening block.')
  const repeated = template.slice(start, end)
  const expected = [...template.slice(0, start), ...blocks.flatMap(id => repeated.map(key => id + '.' + key)), ...template.slice(end)]
  if (JSON.stringify(protocol.questions.map(q => q.id)) !== JSON.stringify(expected)) throw new Error('Questionnaire mismatch.')
  return tracks
}

export function trackMeasure(measure: Measure, id: string): Measure {
  const key = (name: string) => id + '.' + name
  return { show: ids => measure.show(ids.map(key)), answer: (name, value) => measure.answer(key(name), value) }
}

export function masterTrials(plan: MasterTrack[], results: TrialResult[]) {
  if (!plan.length || results.length !== plan.length) throw new Error('Incomplete listening.')
  return plan.map(({ track_id, slots: files }, index) => {
    const { track, seconds_heard, switches } = results[index]
    if (track !== track_id) throw new Error('Track order changed.')
    return { track_id, asset_ids: Object.fromEntries(slots.map(s => [s, files[s].id])), seconds_heard, switches }
  })
}

export async function loadMaster(track: MasterTrack, fetchAudio: (id: string) => Promise<ArrayBuffer>): Promise<LoadedTrack> {
  const decoder = new OfflineAudioContext(2, 1, 44100)
  const versions = await Promise.all(slots.map(async slot => {
    const file = track.slots[slot]
    const bytes = await fetchAudio(file.id)
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    if (Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') !== file.sha256) throw new Error('Audio mismatch.')
    const buf = await decoder.decodeAudioData(bytes)
    if (buf.sampleRate !== 44100 || buf.numberOfChannels !== 2 || buf.length !== 1323000) throw new Error('Invalid master.')
    return { buf, gain: 1, drive: null }
  }))
  const [A, B, C] = versions
  return { id: track.track_id, stim: { slots: { A, B, C }, duration: A.buf.duration }, waveform: A.buf }
}
