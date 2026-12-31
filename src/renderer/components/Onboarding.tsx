import { useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import Icon, { type IconName } from './ui/Icon'

/**
 * Recorrido inicial de 3 pasos para usuarios nuevos. Se muestra una sola
 * vez (persistido en user-prefs como `onboarded`) y se puede saltar.
 */
export default function Onboarding({ onDone }: { onDone: () => void }) {
  const t = useOverlayStore((s) => s.t)
  const [step, setStep] = useState(0)

  const steps: Array<{ icon: IconName; title: string; desc: string }> = [
    { icon: 'eye', title: t('onboarding.s1_title'), desc: t('onboarding.s1_desc') },
    { icon: 'download', title: t('onboarding.s2_title'), desc: t('onboarding.s2_desc') },
    { icon: 'play', title: t('onboarding.s3_title'), desc: t('onboarding.s3_desc') },
    { icon: 'search', title: t('onboarding.s4_title'), desc: t('onboarding.s4_desc') },
  ]
  const last = step === steps.length - 1
  const finish = () => {
    window.electronAPI.setUserPref('onboarded', true).catch((error: unknown) => {
      console.error('[prefs] no se pudo persistir "onboarded":', error)
    })
    onDone()
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm"
      onClick={finish}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={steps[step].title}
        className="w-72 rounded-t8-lg border border-t8-border-hi bg-t8-graphite p-4 text-center shadow-t8-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-t8-red/40 bg-t8-red/10 text-t8-red">
          <Icon name={steps[step].icon} size={22} />
        </span>
        <h2 className="mb-2 font-hud text-xs font-bold uppercase tracking-widest text-t8-red">{steps[step].title}</h2>
        <p className="mb-3 text-[11px] leading-relaxed text-t8-text-2">{steps[step].desc}</p>

        {/* Puntos de progreso */}
        <div className="mb-3 flex justify-center gap-1.5">
          {steps.map((_, i) => (
            <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? 'w-4 bg-t8-red' : 'w-1.5 bg-t8-text-2/30'}`} />
          ))}
        </div>

        <div className="flex gap-2">
          <button onClick={finish} className="cursor-pointer px-2 py-1.5 font-hud text-[10px] uppercase tracking-wider text-t8-text-2 hover:text-t8-text">
            {t('onboarding.skip')}
          </button>
          <button
            onClick={() => (last ? finish() : setStep(step + 1))}
            className="flex-1 cursor-pointer rounded-t8 bg-t8-red py-1.5 font-hud text-[10px] font-bold uppercase tracking-wider text-white transition-opacity hover:opacity-90"
          >
            {last ? t('onboarding.start') : t('onboarding.next')}
          </button>
        </div>
      </div>
    </div>
  )
}
