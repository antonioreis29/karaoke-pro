// Configurações › Backup: cópias automáticas diárias, cópia na hora e restauração.
import { useEffect, useState } from 'react';
import { api, type BackupInfo } from '../api';
import { confirmDialog, fail, toast } from '../store';

const KIND: Record<BackupInfo['backups'][number]['kind'], string> = {
  auto: 'automático',
  manual: 'feito por você',
  'antes-de-restaurar': 'antes de restaurar',
};
const when = (t: number) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

async function restartToFinish() {
  if (!window.kpDesktop) return toast('Feche e abra o Karaoke Pro para concluir a restauração.', 'ok');
  const now = await confirmDialog({
    title: 'Reiniciar agora?',
    message: 'O backup entra no lugar dos dados atuais quando o app abrir de novo. Os dados atuais ficam guardados como "antes de restaurar".',
    confirmLabel: 'Reiniciar agora',
  });
  if (now) await window.kpDesktop.relaunch();
  else toast('A restauração será concluída na próxima vez que o app abrir.', 'ok');
}

export function BackupSection() {
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.backups().then(setInfo).catch(fail);
  }, []);

  const backupNow = async () => {
    setBusy(true);
    try {
      setInfo(await api.backupNow());
      toast('Backup feito.', 'ok');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (b: BackupInfo['backups'][number]) => {
    const ok = await confirmDialog({
      title: `Restaurar o backup de ${when(b.at)}?`,
      message: 'Catálogo, fila, histórico e configurações voltam a ser como eram nesse momento. Os arquivos de música não são alterados.',
      confirmLabel: 'Restaurar',
      danger: true,
    });
    if (!ok) return;
    try {
      setInfo(await api.restoreBackup(b.name));
      await restartToFinish();
    } catch (e) {
      fail(e);
    }
  };

  const list = info?.backups ?? [];
  return (
    <div className="backup">
      <p className="hint">
        O app guarda sozinho uma cópia do catálogo, da fila, do histórico e das configurações uma vez por dia (as últimas 7 ficam guardadas). Os arquivos de
        música não entram na cópia.
      </p>
      {info?.pendingRestore && (
        <p className="backup-pending">
          Há uma restauração esperando: ela será concluída quando o app abrir de novo.{' '}
          {window.kpDesktop && <button type="button" className="btn sm" onClick={() => window.kpDesktop?.relaunch()}>Reiniciar agora</button>}
        </p>
      )}
      <div className="backup-list">
        {info && !list.length && <span className="hint">Nenhum backup ainda.</span>}
        {list.map((b) => (
          <div key={b.name} className="backup-row">
            <span className="backup-when">{when(b.at)}</span>
            <span className="backup-kind">{KIND[b.kind]} · {size(b.size)}</span>
            <button type="button" className="btn sm" onClick={() => restore(b)}>Restaurar</button>
          </div>
        ))}
      </div>
      <div className="about-actions">
        <button type="button" className="btn sm" disabled={busy} onClick={backupNow}>{busy ? 'Fazendo backup…' : 'Fazer backup agora'}</button>
        {window.kpDesktop && <button type="button" className="btn sm" onClick={() => window.kpDesktop?.openBackups()}>Abrir pasta dos backups</button>}
      </div>
    </div>
  );
}
