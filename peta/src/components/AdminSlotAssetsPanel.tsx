import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, Download, ExternalLink } from 'lucide-react';
import { adminGetTaskSlotAssets, downloadReviewImageFile } from '../lib/api';
import { toast } from './Toast';

interface AdminSlotAssetsPanelProps {
  orderId: number;
  enabled?: boolean;
  tone?: 'amber' | 'slate';
}

export function AdminSlotAssetsPanel({
  orderId,
  enabled = true,
  tone = 'amber',
}: AdminSlotAssetsPanelProps) {
  const [downloadingPath, setDownloadingPath] = React.useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['adminTaskSlotAssets', orderId],
    queryFn: () => adminGetTaskSlotAssets(orderId),
    enabled: enabled && Boolean(orderId),
  });

  const handleDownload = async (path: string, url: string | null, prefix: string) => {
    if (downloadingPath) return;
    setDownloadingPath(path);
    try {
      const outcome = await downloadReviewImageFile(path, url, prefix);
      if (outcome === 'downloaded') {
        toast.success('Foto review berhasil diunduh.');
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengunduh foto.');
    } finally {
      setDownloadingPath(null);
    }
  };

  if (isLoading) {
    return <p className="text-[11px] text-muted py-1">Memuat aset per slot...</p>;
  }

  const drafts = data?.drafts || [];
  const images = data?.images || [];
  if (drafts.length === 0 && images.length === 0) {
    return null;
  }

  const unpinnedImages = images.filter(
    (img) => img.draft_index === null || !drafts.some((d) => d.draft_index === img.draft_index),
  );
  const ringClass = tone === 'amber' ? 'ring-amber-200' : 'ring-border';
  const headingClass = tone === 'amber' ? 'text-amber-900' : 'text-dark';

  return (
    <div className="space-y-2">
      {drafts.map((d) => {
        const pairedImg = images.find((img) => img.draft_index === d.draft_index);
        return (
          <div key={d.id} className={`p-2.5 rounded-lg bg-white ring-1 ${ringClass} space-y-1.5`}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className={`text-[10px] font-extrabold uppercase ${headingClass}`}>
                Slot #{d.draft_index + 1} (1 Army = 1 Draf{pairedImg ? ' + 1 Foto' : ''})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(d.comment_text);
                      toast.success(`Draf Slot #${d.draft_index + 1} disalin.`);
                    } catch {
                      toast.error('Gagal menyalin otomatis.');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 text-dark text-[10px] font-bold"
                >
                  <Copy size={10} /> Copy Draf
                </button>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    d.is_assigned ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {d.is_assigned ? 'Dipakai worker' : 'Tersedia'}
                </span>
              </div>
            </div>
            <p className="text-xs text-dark whitespace-pre-line leading-relaxed">{d.comment_text}</p>
            {pairedImg && (
              <div className="flex items-center gap-2.5 pt-1.5 border-t border-black/5 flex-wrap">
                {pairedImg.signedUrl && (
                  <a
                    href={pairedImg.signedUrl}
                    target="_blank"
                    rel="noreferrer"
                    title={`Buka Foto #${pairedImg.image_index}`}
                    className="shrink-0"
                  >
                    <img
                      src={pairedImg.signedUrl}
                      alt={`Foto slot #${d.draft_index + 1}`}
                      className={`w-12 h-12 rounded object-cover ring-1 ${ringClass}`}
                    />
                  </a>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-semibold text-dark">
                    Foto #{pairedImg.image_index} (khusus Slot #{d.draft_index + 1})
                  </p>
                  <p className="text-[10px] text-muted">
                    {pairedImg.is_assigned ? 'Sudah terkunci ke worker' : 'Siap didownload saat diklaim'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {pairedImg.signedUrl && (
                    <a
                      href={pairedImg.signedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-dark text-[11px] font-bold"
                    >
                      <ExternalLink size={11} /> Lihat
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleDownload(
                        pairedImg.storage_path,
                        pairedImg.signedUrl,
                        `review-slot-${d.draft_index + 1}`,
                      )
                    }
                    disabled={downloadingPath === pairedImg.storage_path}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white text-[11px] font-bold"
                  >
                    <Download size={12} />
                    {downloadingPath === pairedImg.storage_path ? 'Mengunduh...' : 'Unduh Foto'}
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {unpinnedImages.length > 0 && (
        <div className={`p-2.5 rounded-lg bg-white ring-1 ${ringClass} space-y-2`}>
          <p className={`text-[10px] font-extrabold uppercase ${headingClass}`}>
            Foto Pool ({unpinnedImages.length} foto — 1 foto per worker)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {unpinnedImages.map((img) => (
              <div key={img.id} className={`flex items-center gap-2 p-2 rounded-lg bg-light/50 ring-1 ${ringClass}`}>
                {img.signedUrl && (
                  <img
                    src={img.signedUrl}
                    alt={`Foto pool #${img.image_index}`}
                    className="w-10 h-10 rounded object-cover shrink-0"
                  />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-bold text-dark">Foto #{img.image_index}</p>
                  <p className="text-[10px] text-muted">{img.is_assigned ? 'Dipakai worker' : 'Tersedia'}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleDownload(img.storage_path, img.signedUrl, `review-foto-${img.image_index}`)
                  }
                  disabled={downloadingPath === img.storage_path}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white text-[10px] font-bold"
                >
                  <Download size={11} />
                  {downloadingPath === img.storage_path ? '...' : 'Unduh'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
