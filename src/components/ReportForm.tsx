import React, { useState } from 'react';
import { Camera, Lock, Sparkles, Upload, X } from 'lucide-react';
import {
  CAMPUS_ZONES,
  ITEM_CATEGORIES,
  ItemCategory,
  ItemType,
} from '../../shared/domain';
import { compressImageToJpeg, submitReport } from '../api/client';
import { CampusZoneMap } from './CampusZoneMap';

interface ReportFormProps {
  onSubmitted: (result: { itemTitle: string; matchCount: number }) => Promise<void>;
}

function toLocalDatetimeValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const ReportForm: React.FC<ReportFormProps> = ({ onSubmitted }) => {
  const [type, setType] = useState<ItemType>('LOST');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ItemCategory>('Backpacks & Bags');
  const [description, setDescription] = useState('');
  const [campusZoneId, setCampusZoneId] = useState('science-block');
  const [locationDetail, setLocationDetail] = useState('');
  const [occurredAt, setOccurredAt] = useState(() =>
    toLocalDatetimeValue(new Date(Date.now() - 3 * 60 * 60 * 1000)),
  );
  const [reporterAlias, setReporterAlias] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');
  const [isDemoSession, setIsDemoSession] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBackpackDemoPreset = () => {
    setType('LOST');
    setTitle('Black JanSport Canvas Backpack');
    setCategory('Backpacks & Bags');
    setDescription(
      'Misplaced my black canvas JanSport backpack while studying near the power outlets on the 2nd floor. Slightly worn corners and small front pocket.',
    );
    setCampusZoneId('science-block');
    setLocationDetail('2nd Floor Study Tables, CS Wing');
    setOccurredAt(toLocalDatetimeValue(new Date(Date.now() - 3 * 60 * 60 * 1000)));
    setReporterAlias('Maya (CS Senior)');
    setPrivateNotes(
      'Silver USB-C charger + red origami crane keychain in front zip pocket; CS-2026 under strap.',
    );
    setIsDemoSession(true);
    setError(null);
  };

  const clearPhoto = () => {
    setImageFile(null);
    setPreviewUrl(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setImageFile(null);
      setPreviewUrl(null);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please choose a JPEG, PNG, or WebP image.');
      return;
    }
    setError(null);
    setImageFile(file);
    const reader = new FileReader();
    reader.onload = () => setPreviewUrl(typeof reader.result === 'string' ? reader.result : null);
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('type', type);
      formData.append('title', title.trim());
      formData.append('category', category);
      formData.append('description', description.trim());
      formData.append('campusZoneId', campusZoneId);
      formData.append('locationDetail', locationDetail.trim());
      formData.append('occurredAt', new Date(occurredAt).toISOString());
      formData.append('reporterAlias', reporterAlias.trim() || 'Campus Member');
      formData.append('privateNotes', privateNotes.trim());
      formData.append('isDemoSession', String(isDemoSession));

      if (imageFile) {
        const compressed = await compressImageToJpeg(imageFile, 1024);
        formData.append('image', compressed, 'upload.jpg');
      }

      const result = await submitReport(formData);
      setTitle('');
      setDescription('');
      setLocationDetail('');
      setPrivateNotes('');
      setIsDemoSession(false);
      setImageFile(null);
      setPreviewUrl(null);
      await onSubmitted({
        itemTitle: result.item.title,
        matchCount: result.matches.length,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="report-form-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl"
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 id="report-form-heading" className="text-xl font-semibold text-white">
            Submit Lost or Found Report
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Triggers live Vision extraction, Campus Context scoring, and Explainable Matching.
          </p>
        </div>

        <button
          type="button"
          onClick={loadBackpackDemoPreset}
          className="inline-flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-medium text-sky-200 transition hover:bg-sky-500/20"
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          Prefill Guided Demo: Lost Backpack
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-200">Report Type</legend>
          <div className="grid grid-cols-2 gap-3">
            {(['LOST', 'FOUND'] as const).map((option) => {
              const active = type === option;
              return (
                <label
                  key={option}
                  className={`flex cursor-pointer items-center justify-center rounded-xl border px-4 py-3 text-sm font-semibold transition ${
                    active
                      ? option === 'LOST'
                        ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                        : 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <input
                    type="radio"
                    name="reportType"
                    value={option}
                    checked={active}
                    onChange={() => setType(option)}
                    className="sr-only"
                  />
                  {option === 'LOST' ? 'I Lost an Item' : 'I Found an Item'}
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="item-title" className="mb-1.5 block text-sm font-medium text-slate-200">
              Item Title <span className="text-rose-400">*</span>
            </label>
            <input
              id="item-title"
              type="text"
              required
              minLength={3}
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Black JanSport Canvas Backpack"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500"
            />
          </div>

          <div>
            <label htmlFor="item-category" className="mb-1.5 block text-sm font-medium text-slate-200">
              Category
            </label>
            <select
              id="item-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ItemCategory)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
            >
              {ITEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="item-description" className="mb-1.5 block text-sm font-medium text-slate-200">
            Public Visual Description <span className="text-rose-400">*</span>
          </label>
          <textarea
            id="item-description"
            required
            rows={3}
            minLength={8}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Color, brand, general wear, and where you were—avoid putting secret contents here."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500"
          />
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="campus-zone" className="mb-1.5 block text-sm font-medium text-slate-200">
              Campus Zone
            </label>
            <select
              id="campus-zone"
              value={campusZoneId}
              onChange={(e) => setCampusZoneId(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
            >
              {CAMPUS_ZONES.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="location-detail" className="mb-1.5 block text-sm font-medium text-slate-200">
              Specific Spot (Optional)
            </label>
            <input
              id="location-detail"
              type="text"
              maxLength={160}
              value={locationDetail}
              onChange={(e) => setLocationDetail(e.target.value)}
              placeholder="e.g., 2nd floor study tables"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500"
            />
          </div>

          <div>
            <label htmlFor="occurred-at" className="mb-1.5 block text-sm font-medium text-slate-200">
              Approx. Date & Time
            </label>
            <input
              id="occurred-at"
              type="datetime-local"
              required
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
            />
          </div>
        </div>

        <CampusZoneMap selectedZoneId={campusZoneId} onSelectZone={setCampusZoneId} />

        <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-4">
          <div className="mb-1.5 flex items-center gap-2 text-sm font-medium text-indigo-200">
            <Lock className="h-4 w-4 text-indigo-300" aria-hidden="true" />
            <label htmlFor="private-notes">
              Private Verification Vault Note (Never Shown Publicly)
            </label>
          </div>
          <p className="mb-2 text-xs text-slate-300">
            {type === 'FOUND'
              ? 'List inside contents, hidden initials, or subtle marks used to quiz claimants.'
              : 'Optional private details you can confirm if matched (e.g., pocket contents, engraving).'}
          </p>
          <input
            id="private-notes"
            type="text"
            maxLength={600}
            value={privateNotes}
            onChange={(e) => setPrivateNotes(e.target.value)}
            placeholder="e.g., Red origami keychain in front pocket, initials CS-2026 under strap"
            className="w-full rounded-xl border border-indigo-500/30 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500"
          />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="reporter-alias" className="mb-1.5 block text-sm font-medium text-slate-200">
              Your Display Alias
            </label>
            <input
              id="reporter-alias"
              type="text"
              maxLength={40}
              value={reporterAlias}
              onChange={(e) => setReporterAlias(e.target.value)}
              placeholder="e.g., Maya (CS Senior)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500"
            />
          </div>

          <div>
            <label htmlFor="item-photo" className="mb-1.5 block text-sm font-medium text-slate-200">
              Item Photo (Optional, auto-compressed)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="item-photo"
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-slate-200 hover:border-slate-500"
              >
                <Camera className="h-4 w-4 text-sky-400" aria-hidden="true" />
                {imageFile ? imageFile.name : 'Choose JPEG / PNG / WebP'}
              </label>
              <input
                id="item-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
              {previewUrl && imageFile && (
                <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5">
                  <img
                    src={previewUrl}
                    alt="Selected item preview"
                    className="h-9 w-9 rounded-lg object-cover"
                  />
                  <span className="text-[11px] text-slate-300">
                    {Math.max(1, Math.round(imageFile.size / 1024))} KB → ≤1024px JPEG
                  </span>
                  <button
                    type="button"
                    onClick={clearPhoto}
                    aria-label="Remove selected photo"
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {submitting ? 'Running 5-Agent Pipeline...' : 'Submit Report & Analyze Matches'}
          </button>
        </div>
      </form>
    </section>
  );
};
