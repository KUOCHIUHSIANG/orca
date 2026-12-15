import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'

export type CopiedText = 'command' | 'path' | 'error'

function copiedMessage(what: CopiedText): string {
  switch (what) {
    case 'command':
      return translate('auto.components.serverFiles.template.copied', 'Command copied')
    case 'path':
      return translate('auto.components.serverFiles.actions.pathCopied', 'Path copied')
    case 'error':
      return translate('auto.components.serverFiles.jobs.errorCopied', 'Error copied')
  }
}

/** Orca's main-process clipboard: navigator.clipboard silently fails whenever the page lacks focus. */
export async function copyText(text: string, what: CopiedText): Promise<void> {
  try {
    await window.api.ui.writeClipboardText(text)
    toast.success(copiedMessage(what))
  } catch {
    toast.error(
      translate('auto.components.serverFiles.clipboardFailed', 'Could not copy to the clipboard')
    )
  }
}
