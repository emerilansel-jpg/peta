import { ImagePlus, Layers, Trash2, Upload } from 'lucide-react';
import { MAX_GOOGLE_MAPS_REVIEW_PHOTOS } from '../lib/api';
import type { ReviewImageDraft } from '../hooks/useOrderReviewImages';

export function SingleReviewImagePicker({
  reviewIndex,
  image,
  onSelectFile,
  onRemove,
  accentClass = 'emerald',
}: {
  reviewIndex: number;
  image: ReviewImageDraft | null;
  onSelectFile: (file: File) => void;
  onRemove: () => void;
  accentClass?: 'emerald' | 'orange';
}) {
  const borderHover =
    accentClass === 'emerald'
      ? 'hover:border-emerald-500 hover:text-emerald-700'
      : 'hover:border-orange-500 hover:text-orange-700';

  if (image) {
    return (
      <div className="mt-2.5 flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
        <img
          src={image.url}
          alt={`Review #${reviewIndex + 1} photo`}
          className="w-14 h-14 rounded-lg object-cover ring-1 ring-slate-200 shrink-0 bg-white"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-slate-900 truncate">{image.file.name}</p>
          <p className="text-[11px] text-emerald-700 font-medium mt-0.5">
            Unique photo locked to Review #{reviewIndex + 1}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <label className="cursor-pointer px-2.5 py-1.5 rounded-lg ring-1 ring-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Replace
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) onSelectFile(file);
              }}
            />
          </label>
          <button
            type="button"
            onClick={onRemove}
            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
            aria-label={`Remove photo for Review #${reviewIndex + 1}`}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-2.5">
      <label
        className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 text-xs font-semibold text-slate-600 cursor-pointer transition ${borderHover}`}
      >
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onSelectFile(file);
          }}
        />
        <ImagePlus size={14} />
        Attach unique photo for Review #{reviewIndex + 1} (optional)
      </label>
    </div>
  );
}

export function BulkReviewImagesToolbar({
  quantity,
  attachedCount,
  onBulkFiles,
}: {
  quantity: number;
  attachedCount: number;
  onBulkFiles: (files: FileList | null) => void;
}) {
  if (quantity <= 1) return null;
  const remaining = Math.max(0, quantity - attachedCount);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
      <div className="text-xs text-emerald-950">
        <p className="font-bold flex items-center gap-1.5">
          <Layers size={14} className="text-emerald-700" />
          1 unique photo per review ({attachedCount}/{quantity} attached)
        </p>
        <p className="text-[11px] text-emerald-800 mt-0.5">
          Each image is bound strictly to its own review so PeTa workers never reuse the same photo.
        </p>
      </div>
      <label
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition ${
          remaining === 0
            ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
            : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-sm'
        }`}
      >
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          disabled={remaining === 0}
          className="hidden"
          onChange={(e) => {
            onBulkFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <Upload size={13} />
        {remaining === 0 ? 'All reviews have photos' : `Bulk attach (#1 → #${quantity})`}
      </label>
    </div>
  );
}

export function PoolReviewImagesPicker({
  quantity,
  images,
  onAddFiles,
  onRemove,
  accentClass = 'emerald',
}: {
  quantity: number;
  images: ReviewImageDraft[];
  onAddFiles: (files: FileList | null) => void;
  onRemove: (index: number) => void;
  accentClass?: 'emerald' | 'orange';
}) {
  const maxPhotos = Math.min(MAX_GOOGLE_MAPS_REVIEW_PHOTOS, Math.max(1, quantity));
  const hoverClass =
    accentClass === 'emerald'
      ? 'hover:border-emerald-500 hover:text-emerald-700'
      : 'hover:border-orange-500 hover:text-orange-700';

  return (
    <div>
      <p className="text-xs text-slate-500 mb-3 leading-relaxed">
        Upload up to <b className="text-slate-700">{maxPhotos}</b> unique photo{maxPhotos === 1 ? '' : 's'} (JPG, PNG, WEBP · max 5 MB each). Each reviewer automatically receives a <b className="text-slate-700">different photo</b> — duplicates are blocked. Remaining reviews stay text-only.
      </p>
      {images.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-3">
          {images.map((img, i) => (
            <div key={img.id} className="relative rounded-xl overflow-hidden ring-1 ring-slate-200 bg-slate-50">
              <div className="h-20 w-full bg-white">
                <img src={img.url} alt={`Photo ${i + 1}`} className="w-full h-full object-cover" />
              </div>
              <div className="px-2 py-1 text-[10px] font-semibold text-slate-700 truncate">
                Photo #{i + 1} → Worker #{i + 1}
              </div>
              <button
                type="button"
                onClick={() => onRemove(i)}
                className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/75 text-white text-[11px] flex items-center justify-center hover:bg-rose-600"
                aria-label={`Remove photo ${i + 1}`}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <label
        className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-dashed text-sm font-semibold transition ${
          images.length >= maxPhotos
            ? 'border-slate-200 text-slate-400 cursor-not-allowed'
            : `border-slate-300 text-slate-700 cursor-pointer ${hoverClass}`
        }`}
      >
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          disabled={images.length >= maxPhotos}
          className="hidden"
          onChange={(e) => {
            onAddFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <ImagePlus size={16} />
        {images.length === 0 ? `Add photos (0/${maxPhotos})` : `Add more (${images.length}/${maxPhotos})`}
      </label>
    </div>
  );
}
