import { SettingsStore } from '../settings/SettingsStore'
import { toast } from './toast'

/** One click to make a ramp test's FTP the rider's FTP; shows when it already is. */
export default function ApplyFtpButton({ ftpW, compact }: { ftpW: number; compact?: boolean }) {
  const current = SettingsStore((s) => s.ftpW)
  if (current === ftpW) return <span className="ftp-applied">{compact ? 'Your FTP' : `FTP set to ${ftpW} W`}</span>
  return (
    <button
      className={compact ? 'ghost-button' : 'primary-button'}
      onClick={() => {
        SettingsStore.getState().update({ ftpW })
        toast(`FTP set to ${ftpW} W (was ${current} W)`)
      }}
    >
      Set FTP to {ftpW} W
    </button>
  )
}
