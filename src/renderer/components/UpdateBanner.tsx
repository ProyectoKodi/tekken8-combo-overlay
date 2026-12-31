import { useEffect, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'

export default function UpdateBanner() {
  const t = useOverlayStore((s) => s.t)
  const [updateInfo, setUpdateInfo] = useState<{ version: string } | null>(null)
  const [isDownloading, setIsDownloading] = useState(false)
  const [isReady, setIsReady] = useState(false)

  useEffect(() => {
    const unAvail = window.electronAPI.onUpdateAvailable((info) => setUpdateInfo(info))
    const unDown = window.electronAPI.onUpdateDownloaded(() => {
      setIsDownloading(false)
      setIsReady(true)
    })
    return () => { unAvail(); unDown() }
  }, [])

  if (!updateInfo) return null

  const handleUpdate = () => {
    if (isReady) {
      window.electronAPI.quitAndInstall()
    } else {
      setIsDownloading(true)
      window.electronAPI.startUpdateDownload()
    }
  }

  return (
    <div className="flex animate-slide-down items-center justify-between border-b border-t8-info/40 bg-t8-info/15 px-4 py-1">
      <span className="font-hud text-[10px] text-t8-text">
        {isReady
          ? t('update.ready')
          : t('update.available', { version: updateInfo.version })}
      </span>
      <button
        onClick={handleUpdate}
        disabled={isDownloading}
        className="cursor-pointer rounded-t8 bg-t8-red px-2 py-0.5 font-hud text-[9px] font-bold uppercase tracking-wider text-white transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {isDownloading ? t('update.downloading') : isReady ? t('update.install') : t('update.now')}
      </button>
    </div>
  )
}
