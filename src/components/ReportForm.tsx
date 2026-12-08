import React, { useState } from 'react';
import { Camera, Lock, Sparkles, Upload, X } from 'lucide-react';
import {
  formatShortLocation,
  GeoLocation,
  ITEM_CATEGORIES,
  ItemCategory,
  ItemType,
} from '../../shared/domain';
import { compressImageToJpeg, submitReport } from '../api/client';
import { GlobalLocationPicker } from './GlobalLocationPicker';

const DEFAULT_LOCATION: GeoLocation = {
  latitude: 12.9756,
  longitude: 77.6066,
  formattedAddress: 'MG Road Metro Station, Bengaluru, Karnataka, India',
  city: 'Bengaluru',
  country: 'India',
  placeId: 'osm:seed-mg-road-blr',
};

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
  const [location, setLocation] = useState<GeoLocation>(DEFAULT_LOCATION);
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
      'Misplaced my black canvas JanSport backpack while waiting near the charging bench on the station concourse. Slightly worn corners and small front pocket.',
    );
    setLocation(DEFAULT_LOCATION);
    setLocationDetail('Platform Concourse Charging Bench, Gate B');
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
      formData.append('location', JSON.stringify(location));
      formData.append('locationDetail', locationDetail.trim());
      formData.append('occurredAt', new Date(occurredAt).toISOString());
      formData.append('reporterAlias', reporterAlias.trim() || 'Community Member');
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

  const errorId = error ? 'report-form-error' : undefined;

  return (
    <section
      aria-labelledby="report-form-heading"
      className="rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-xs"
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
        <div>
          <h2 id="report-form-heading" className="text-xl font-bold text-[#0F172A]">
            Submit Lost or Found Report
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            Runs Vision extraction, Geospatial Context scoring, and Explainable Matching automatically.
          </p>
        </div>

        <button
          type="button"
          onClick={loadBackpackDemoPreset}
          className="inline-flex items-center gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-xs font-semibold text-[#1D4ED8] transition hover:bg-[#DBEAFE]"
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          Prefill Guided Demo: Lost Backpack
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        aria-describedby={errorId}
        className="space-y-5"
        noValidate
      >
        <fieldset>
          <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#475569]">
            Report Type
          </legend>
          <div className="grid grid-cols-2 gap-3">
            {(['LOST', 'FOUND'] as const).map((option) => {
              const active = type === option;
              return (
                <label
                  key={option}
                  className={`flex cursor-pointer items-center justify-center rounded-lg border px-4 py-3 text-sm font-semibold transition ${
                    active
                      ? option === 'LOST'
                        ? 'border-[#B45309] bg-[#FFFBEB] text-[#B45309]'
                        : 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                      : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] hover:border-[#94A3B8]'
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
            <label htmlFor="item-title" className="mb-1.5 block text-xs font-semibold text-[#0F172A]">
              Item Title <span className="text-[#BE123C]">*</span>
            </label>
            <input
              id="item-title"
              type="text"
              required
              minLength={3}
              maxLength={100}
              aria-invalid={Boolean(error && title.trim().length < 3)}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Black JanSport Canvas Backpack"
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8]"
            />
          </div>

          <div>
            <label htmlFor="item-category" className="mb-1.5 block text-xs font-semibold text-[#0F172A]">
              Category
            </label>
            <select
              id="item-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ItemCategory)}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A]"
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
          <label
            htmlFor="item-description"
            className="mb-1.5 block text-xs font-semibold text-[#0F172A]"
          >
            Public Visual Description <span className="text-[#BE123C]">*</span>
          </label>
          <textarea
            id="item-description"
            required
            rows={3}
            minLength={8}
            maxLength={1000}
            aria-invalid={Boolean(error && description.trim().length < 8)}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Color, brand, general wear, and context—keep secret inside contents in the Private Vault below."
            className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8]"
          />
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-[#0F172A]">
              Selected Area
            </span>
            <div
              aria-live="polite"
              className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] truncate"
            >
              {formatShortLocation(location)}
            </div>
          </div>

          <div>
            <label
              htmlFor="location-detail"
              className="mb-1.5 block text-xs font-semibold text-[#0F172A]"
            >
              Micro-Location / Venue Note (Optional)
            </label>
            <input
              id="location-detail"
              type="text"
              maxLength={160}
              value={locationDetail}
              onChange={(e) => setLocationDetail(e.target.value)}
              placeholder="e.g., Gate B bench, Terminal 2 café"
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8]"
            />
          </div>

          <div>
            <label htmlFor="occurred-at" className="mb-1.5 block text-xs font-semibold text-[#0F172A]">
              Approx. Date &amp; Time
            </label>
            <input
              id="occurred-at"
              type="datetime-local"
              required
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A]"
            />
          </div>
        </div>

        <GlobalLocationPicker location={location} onChange={setLocation} />

        {/* Forensic Blind Vault Field */}
        <div className="rounded-xl border border-[#C7D2FE] bg-[#EEF2FF]/70 p-4">
          <div className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#4338CA]">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <label htmlFor="private-notes">
              Private Verification Vault Note (Server-Only · Never Published)
            </label>
          </div>
          <p className="mb-2.5 text-xs text-[#475569]">
            {type === 'FOUND'
              ? 'Describe inside contents, initials, or hidden marks used by VerificationAgent to quiz claimants.'
              : 'Optional private details you can confirm if matched (e.g., pocket contents, engraving).'}
          </p>
          <input
            id="private-notes"
            type="text"
            maxLength={600}
            value={privateNotes}
            onChange={(e) => setPrivateNotes(e.target.value)}
            placeholder="e.g., Red origami keychain in front pocket, initials CS-2026 under strap"
            className="w-full rounded-lg border border-[#C7D2FE] bg-white px-3.5 py-2 text-sm text-[#0F172A] placeholder-[#94A3B8]"
          />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label
              htmlFor="reporter-alias"
              className="mb-1.5 block text-xs font-semibold text-[#0F172A]"
            >
              Display Alias
            </label>
            <input
              id="reporter-alias"
              type="text"
              maxLength={40}
              value={reporterAlias}
              onChange={(e) => setReporterAlias(e.target.value)}
              placeholder="e.g., Maya (CS Senior)"
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8]"
            />
          </div>

          <div>
            <label htmlFor="item-photo" className="mb-1.5 block text-xs font-semibold text-[#0F172A]">
              Item Photograph (Optional · Auto-Compressed)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="item-photo"
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                <Camera className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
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
                <div className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5">
                  <img
                    src={previewUrl}
                    alt="Selected item preview"
                    className="h-9 w-9 rounded object-cover"
                  />
                  <span className="tabular-nums text-[11px] text-[#475569]">
                    {Math.max(1, Math.round(imageFile.size / 1024))} KB → ≤1024px JPEG
                  </span>
                  <button
                    type="button"
                    onClick={clearPhoto}
                    aria-label="Remove selected photo"
                    className="rounded p-1 text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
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
            id="report-form-error"
            role="alert"
            className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]"
          >
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-4">
          <span className="text-xs text-[#475569]">
            {submitting
              ? 'Running Vision → Context → Matching → Recovery Coordinator...'
              : 'All five investigation stages execute automatically on submit.'}
          </span>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {submitting ? 'Investigating...' : 'Submit & Run 5-Agent Investigation'}
          </button>
        </div>
      </form>
    </section>
  );
};
