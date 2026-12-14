import { useEffect, useRef, useState } from "react"
import { Play, Square } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Section } from "@/components/study/shared"
import type { Messages } from "@/i18n"
import type { PilotCopy } from "@/pilot-copy"
import type { Notice } from "@/lib/study-api"

type Copy = { t: Messages; copy: PilotCopy }
export type Calibration = { reference: "tone-1000hz-v1"; confirmed: true; elapsed_ms: number }
export type Declarations = { eligible: boolean; understood: boolean; voluntary: boolean }

export function Consent({ t, copy, notice, busy, onBack, onStart }: Copy & {
  notice: Notice; busy: boolean; onBack: () => void; onStart: (value: Declarations) => void
}) {
  const [values, setValues] = useState<Declarations>({ eligible: false, understood: false, voluntary: false })
  return (
    <Card>
      <CardContent className="flex flex-col gap-6">
        <Section title={copy.consent}><p>{copy.intro}</p></Section>
        <Section title={t.privacyTitle}>
          <p>{copy.data}</p>
          {notice.notice.paragraphs.map(p => <p key={p}>{p}</p>)}
        </Section>
        {(["eligible", "understood", "voluntary"] as const).map(key => (
          <Label key={key} htmlFor={key} className="flex cursor-pointer items-start gap-3 text-base leading-snug font-normal">
            <Checkbox id={key} checked={values[key]} disabled={busy}
              onCheckedChange={v => setValues(old => ({ ...old, [key]: v === true }))} />
            <span>{copy[key]} {key === "voluntary" && notice.notice.acknowledgement}</span>
          </Label>
        ))}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-3">
        <Button size="lg" variant="outline" disabled={busy} onClick={onBack}>{copy.back}</Button>
        <Button size="lg" disabled={busy || !Object.values(values).every(Boolean)} onClick={() => onStart(values)}>
          {busy ? t.starting : t.start}
        </Button>
      </CardFooter>
    </Card>
  )
}

// Subjective volume check, never an estimate of sound pressure or device gain.
export function VolumeCheck({ t, copy, onDone }: Copy & { onDone: (value: Calibration) => void }) {
  const ctx = useRef<AudioContext | null>(null)
  const begin = useRef(0)
  const [phase, setPhase] = useState<"idle" | "playing" | "complete" | "error">("idle")
  const [confirmed, setConfirmed] = useState(false)
  const playing = phase === "playing"
  function stop() {
    const current = ctx.current
    ctx.current = null
    if (current) void current.close().catch(() => {})
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden && ctx.current) { stop(); setPhase("idle") }
    }
    document.addEventListener("visibilitychange", hide)
    return () => { document.removeEventListener("visibilitychange", hide); stop() }
  }, [])

  async function play() {
    if (ctx.current) { stop(); setPhase("idle"); return }
    setConfirmed(false)
    setPhase("playing")
    try {
      const audio = new AudioContext()
      ctx.current = audio
      await audio.resume()
      if (ctx.current !== audio) return
      if (!begin.current) begin.current = performance.now()
      const tone = audio.createOscillator()
      const volume = audio.createGain()
      tone.frequency.value = 1000
      const now = audio.currentTime
      volume.gain.setValueAtTime(0, now)
      volume.gain.linearRampToValueAtTime(0.1, now + 0.4)
      volume.gain.setValueAtTime(0.1, now + 2.7)
      volume.gain.linearRampToValueAtTime(0, now + 3)
      tone.connect(volume).connect(audio.destination)
      tone.onended = () => {
        if (ctx.current !== audio) return
        stop()
        setPhase("complete")
      }
      tone.start(now)
      tone.stop(now + 3)
    } catch { stop(); setPhase("error") }
  }
  return (
    <Card>
      <CardContent className="flex flex-col gap-6">
        <Section title={copy.volume}><p>{copy.instructions}</p></Section>
        <Button size="lg" variant="outline" onClick={play}>
          {playing ? <Square aria-hidden /> : <Play aria-hidden />}
          {playing ? t.pause : t.play} · 1 kHz · 3 s
        </Button>
        {phase === "error" && <p role="alert" className="text-destructive">{t.loadError}</p>}
        <Label htmlFor="heard" className="flex items-start gap-3 text-base leading-snug font-normal">
          <Checkbox id="heard" disabled={phase !== "complete"} checked={confirmed} onCheckedChange={v => setConfirmed(v === true)} />
          {copy.heard}
        </Label>
      </CardContent>
      <CardFooter>
        <Button size="lg" disabled={!confirmed || phase !== "complete"} onClick={() => onDone({
          reference: "tone-1000hz-v1", confirmed: true, elapsed_ms: Math.max(3000, Math.round(performance.now() - begin.current))
        })}>{t.continue}</Button>
      </CardFooter>
    </Card>
  )
}
