import { openModal } from './util.js';
import { t } from './i18n.js';
import { createExportPanel } from './exportPanel.js';

export function openOutputPanel(source, label = '', { initialFont = null } = {}) {
  const host = document.createElement('div');
  host.style.maxWidth = '520px';
  let panel = null;
  const { close } = openModal({
    title: t('export.title') + (label ? ' — ' + label : ''),
    body: host,
    onClose: () => panel?.destroy()
  });
  panel = createExportPanel(host, {
    source,
    label,
    initialFont,
    onSave: () => {}
  });
  return { close, panel };
}
