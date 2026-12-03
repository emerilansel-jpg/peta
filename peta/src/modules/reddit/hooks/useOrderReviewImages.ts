import { useState } from 'react';
import { toast } from 'react-hot-toast';
import {
  attachGoogleMapsReviewImages,
  MAX_GOOGLE_MAPS_REVIEW_PHOTOS,
  uploadGoogleMapsReviewImage,
  validateAndHashReviewImage,
  type ReviewImageAttachItem,
} from '../lib/api';

export interface ReviewImageDraft {
  id: string;
  file: File;
  url: string;
  hash: string;
}

export async function buildUniqueReviewImageDrafts(
  files: FileList | File[] | null,
  existingHashes: Iterable<string>,
  maxAdditions: number,
): Promise<ReviewImageDraft[]> {
  if (!files) return [];
  const list = Array.from(files);
  if (list.length === 0 || maxAdditions <= 0) return [];

  const seen = new Set(existingHashes);
  const created: ReviewImageDraft[] = [];

  for (const file of list) {
    if (created.length >= maxAdditions) {
      toast.error(`Maximum ${maxAdditions} additional photo${maxAdditions === 1 ? '' : 's'} allowed for this order.`);
      break;
    }
    try {
      const { hash } = await validateAndHashReviewImage(file, seen);
      seen.add(hash);
      created.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        url: URL.createObjectURL(file),
        hash,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `${file.name}: invalid photo.`);
    }
  }

  return created;
}

export async function uploadAndAttachOrderReviewImages(opts: {
  orderId: number;
  reviewMode: 'brief' | 'custom';
  quantity: number;
  customImages: (ReviewImageDraft | null)[];
  briefImages: ReviewImageDraft[];
  onProgress?: (done: number, total: number) => void;
}): Promise<number> {
  const queue: Array<{ draft: ReviewImageDraft; draftIndex: number | null }> =
    opts.reviewMode === 'custom'
      ? opts.customImages
          .slice(0, opts.quantity)
          .map((draft, idx) => (draft ? { draft, draftIndex: idx } : null))
          .filter((x): x is { draft: ReviewImageDraft; draftIndex: number } => x !== null)
      : opts.briefImages
          .slice(0, opts.quantity)
          .map((draft) => ({ draft, draftIndex: null }));

  if (queue.length === 0) return 0;

  opts.onProgress?.(0, queue.length);
  const attachItems: ReviewImageAttachItem[] = [];
  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i];
    const storagePath = await uploadGoogleMapsReviewImage(opts.orderId, entry.draft.file, i + 1);
    attachItems.push({
      storagePath,
      draftIndex: entry.draftIndex,
      fileHash: entry.draft.hash,
    });
    opts.onProgress?.(i + 1, queue.length);
  }

  await attachGoogleMapsReviewImages(opts.orderId, attachItems);
  return attachItems.length;
}

export function useOrderReviewImages(initialQuantity = 1) {
  const [customImages, setCustomImages] = useState<(ReviewImageDraft | null)[]>(() => Array(initialQuantity).fill(null));
  const [briefImages, setBriefImages] = useState<ReviewImageDraft[]>([]);

  const syncQuantity = (nextQty: number) => {
    setCustomImages((prev) => {
      const next = [...prev];
      while (next.length < nextQty) next.push(null);
      for (let i = nextQty; i < next.length; i++) {
        if (next[i]) URL.revokeObjectURL(next[i]!.url);
      }
      return next.slice(0, nextQty);
    });
    setBriefImages((prev) => {
      if (prev.length <= nextQty) return prev;
      for (let i = nextQty; i < prev.length; i++) {
        URL.revokeObjectURL(prev[i].url);
      }
      return prev.slice(0, nextQty);
    });
  };

  const setCustomImageAt = async (index: number, file: File) => {
    const otherHashes = customImages
      .filter((img, i): img is ReviewImageDraft => i !== index && img !== null)
      .map((img) => img.hash);

    try {
      const { hash } = await validateAndHashReviewImage(file, otherHashes);
      const url = URL.createObjectURL(file);
      const draft: ReviewImageDraft = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        url,
        hash,
      };
      setCustomImages((prev) => {
        const next = [...prev];
        while (next.length <= index) next.push(null);
        if (next[index]) URL.revokeObjectURL(next[index]!.url);
        next[index] = draft;
        return next;
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `${file.name}: duplicate or invalid image.`);
    }
  };

  const removeCustomImageAt = (index: number) => {
    setCustomImages((prev) => {
      const next = [...prev];
      if (next[index]) URL.revokeObjectURL(next[index]!.url);
      next[index] = null;
      return next;
    });
  };

  const addBulkCustomImages = async (files: FileList | null, quantity: number) => {
    const slots = customImages.slice(0, quantity);
    const emptyIndices = Array.from({ length: quantity }, (_, i) => i).filter((i) => !slots[i]);
    if (emptyIndices.length === 0) {
      toast.error('Every review already has a photo attached.');
      return;
    }
    const existingHashes = slots.filter((img): img is ReviewImageDraft => img !== null).map((img) => img.hash);
    const created = await buildUniqueReviewImageDrafts(files, existingHashes, emptyIndices.length);
    if (created.length === 0) return;

    setCustomImages((prev) => {
      const next = [...prev];
      while (next.length < quantity) next.push(null);
      created.forEach((draft, k) => {
        const targetIdx = emptyIndices[k];
        if (targetIdx !== undefined) next[targetIdx] = draft;
      });
      return next;
    });
    toast.success(`Attached ${created.length} unique photo${created.length === 1 ? '' : 's'} to reviews.`);
  };

  const addBriefImages = async (files: FileList | null, quantity: number) => {
    const maxPhotos = Math.min(MAX_GOOGLE_MAPS_REVIEW_PHOTOS, Math.max(1, quantity));
    const remaining = Math.max(0, maxPhotos - briefImages.length);
    if (remaining === 0) {
      toast.error(`Maximum ${maxPhotos} photo${maxPhotos === 1 ? '' : 's'} for ${quantity} review${quantity === 1 ? '' : 's'}.`);
      return;
    }
    const created = await buildUniqueReviewImageDrafts(files, briefImages.map((img) => img.hash), remaining);
    if (created.length > 0) {
      setBriefImages((prev) => [...prev, ...created]);
    }
  };

  const removeBriefImageAt = (index: number) => {
    setBriefImages((prev) => {
      const next = [...prev];
      const [removed] = next.splice(index, 1);
      if (removed) URL.revokeObjectURL(removed.url);
      return next;
    });
  };

  const getAttachedCount = (reviewMode: 'brief' | 'custom', quantity: number) =>
    reviewMode === 'custom'
      ? customImages.slice(0, quantity).filter(Boolean).length
      : Math.min(briefImages.length, quantity);

  const uploadForOrder = (
    orderId: number,
    reviewMode: 'brief' | 'custom',
    quantity: number,
    onProgress?: (done: number, total: number) => void,
  ) =>
    uploadAndAttachOrderReviewImages({
      orderId,
      reviewMode,
      quantity,
      customImages,
      briefImages,
      onProgress,
    });

  return {
    customImages,
    briefImages,
    syncQuantity,
    setCustomImageAt,
    removeCustomImageAt,
    addBulkCustomImages,
    addBriefImages,
    removeBriefImageAt,
    getAttachedCount,
    uploadForOrder,
  };
}
