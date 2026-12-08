import React, { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Eye,
  Lock,
  MapPin,
  ShieldCheck,
  Sparkles,
  Tag,
  Upload,
  X,
} from 'lucide-react';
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
  const [touched, setTouched] = useState<{ title?: boolean; description?: boolean }>({});

  const titleTrimmed = title.trim();
  const descriptionTrimmed = description.trim();
  const titleInvalid = titleTrimmed.length < 3;
  const descriptionInvalid = descriptionTrimmed.length < 8;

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
    setTouched({});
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
    setTouched({ title: true, description: true });

    if (titleInvalid || descriptionInvalid) {
      const issues: string[] = [];
      if (titleInvalid) issues.push('Item Title must be at least 3 characters (include color, brand, and item type).');
      if (descriptionInvalid) issues.push('Public Visual Description must be at least 8 characters so AI can extract visual traits.');
      setError(issues.join(' '));
      return;
    }

    const parsedDate = new Date(occurredAt);
    if (Number.isNaN(parsedDate.getTime())) {
      setError('Please select a valid approximate date and time.');
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('type', type);
      formData.append('title', titleTrimmed);
      formData.append('category', category);
      formData.append('description', descriptionTrimmed);
      formData.append('location', JSON.stringify(location));
      formData.append('locationDetail', locationDetail.trim());
      formData.append('occurredAt', parsedDate.toISOString());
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
      setTouched({});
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
            Follow the 4 guided steps below. Separate public appearance from private proof so
            RETRACE AI matches accurately and keeps ownership secure.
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

      {/* Quick completion checklist */}
      <div className="mb-5 grid gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs sm:grid-cols-4">
        <div className="flex items-center gap-2 font-medium text-[#0F172A]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#047857]" aria-hidden="true" />
          <span>1. Type &amp; Brand/Item</span>
        </div>
        <div className="flex items-center gap-2 font-medium text-[#0F172A]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#047857]" aria-hidden="true" />
          <span>2. Exact Map Pin &amp; Time</span>
        </div>
        <div className="flex items-center gap-2 font-medium text-[#0F172A]">
          <CheckCircle2
            className={`h-4 w-4 shrink-0 ${!descriptionInvalid ? 'text-[#047857]' : 'text-[#94A3B8]'}`}
            aria-hidden="true"
          />
          <span>3. Public Visual Details</span>
        </div>
        <div className="flex items-center gap-2 font-medium text-[#0F172A]">
          <CheckCircle2
            className={`h-4 w-4 shrink-0 ${privateNotes.trim().length > 0 ? 'text-[#047857]' : 'text-[#94A3B8]'}`}
            aria-hidden="true"
          />
          <span>4. Secret Vault Proof</span>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        aria-describedby={errorId}
        className="space-y-6"
        noValidate
      >
        {/* STEP 1 */}
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0F172A] text-xs font-bold text-white">
                1
              </span>
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#0F172A]">
                <Tag className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
                Report Type &amp; Item Basics
              </h3>
            </div>
            <span className="text-[11px] font-medium text-[#475569]">Required fields marked *</span>
          </div>

          <fieldset>
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#475569]">
              What happened?
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(['LOST', 'FOUND'] as const).map((option) => {
                const active = type === option;
                return (
                  <label
                    key={option}
                    className={`flex cursor-pointer flex-col rounded-lg border px-4 py-3 transition ${
                      active
                        ? option === 'LOST'
                          ? 'border-[#B45309] bg-[#FFFBEB] text-[#B45309] ring-1 ring-[#B45309]/20'
                          : 'border-[#047857] bg-[#ECFDF5] text-[#047857] ring-1 ring-[#047857]/20'
                        : 'border-[#CBD5E1] bg-white text-[#475569] hover:border-[#94A3B8]'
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
                    <span className="text-sm font-bold">
                      {option === 'LOST' ? 'I Lost an Item' : 'I Found an Item'}
                    </span>
                    <span className="mt-0.5 text-[11px] text-[#475569]">
                      {option === 'LOST'
                        ? 'Search matched found reports & prove ownership via Blind Vault.'
                        : 'Protect the item & let AI quiz claimants privately before handover.'}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="item-title" className="mb-1 block text-xs font-semibold text-[#0F172A]">
                Item Title <span className="text-[#BE123C]">*</span>
              </label>
              <p className="mb-1.5 text-[11px] text-[#475569]">
                Include <strong>color + brand + item name</strong> (avoid vague titles like &ldquo;Bag&rdquo;).
              </p>
              <input
                id="item-title"
                type="text"
                required
                minLength={3}
                maxLength={100}
                aria-invalid={Boolean((touched.title || error) && titleInvalid)}
                value={title}
                onBlur={() => setTouched((prev) => ({ ...prev, title: true }))}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Black JanSport Canvas Backpack or Silver Apple MacBook Pro"
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8]"
              />
              {touched.title && titleInvalid && (
                <p className="mt-1 text-xs font-medium text-[#BE123C]">
                  Please enter at least 3 characters (include color, brand, or model).
                </p>
              )}
            </div>

            <div>
              <label htmlFor="item-category" className="mb-1 block text-xs font-semibold text-[#0F172A]">
                Category
              </label>
              <p className="mb-1.5 text-[11px] text-[#475569]">
                Prevents unrelated cross-category matches during investigation.
              </p>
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
        </div>

        {/* STEP 2 */}
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0F172A] text-xs font-bold text-white">
                2
              </span>
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#0F172A]">
                <MapPin className="h-4 w-4 text-[#047857]" aria-hidden="true" />
                Where &amp; When It Happened
              </h3>
            </div>
            <span className="text-[11px] text-[#475569]">
              Location boosts matching only when visual traits also align
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-[#0F172A]">
                Selected Area
              </span>
              <div
                aria-live="polite"
                className="truncate rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A]"
              >
                {formatShortLocation(location)}
              </div>
            </div>

            <div>
              <label
                htmlFor="location-detail"
                className="mb-1.5 block text-xs font-semibold text-[#0F172A]"
              >
                Exact Spot / Venue Note (Optional)
              </label>
              <input
                id="location-detail"
                type="text"
                maxLength={160}
                value={locationDetail}
                onChange={(e) => setLocationDetail(e.target.value)}
                placeholder="e.g., Gate B bench, Terminal 2 café, Seat 14B"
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
        </div>

        {/* STEP 3 */}
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0F172A] text-xs font-bold text-white">
                3
              </span>
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#0F172A]">
                <Eye className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
                Public Visual Description &amp; Photo
              </h3>
            </div>
            <span className="tabular-nums text-[11px] text-[#475569]">
              {description.length} / 1000 chars (min 8)
            </span>
          </div>

          <div>
            <label
              htmlFor="item-description"
              className="mb-1 block text-xs font-semibold text-[#0F172A]"
            >
              Public Visual Description <span className="text-[#BE123C]">*</span>
            </label>
            <p className="mb-1.5 text-[11px] text-[#475569]">
              Describe <strong>outer appearance only</strong>: color, brand/logo, material, wear, or stickers.{' '}
              <strong className="text-[#B45309]">
                Do NOT write inside contents or secret serials here
              </strong>{' '}
              — keep secrets in Step 4.
            </p>
            <textarea
              id="item-description"
              required
              rows={3}
              minLength={8}
              maxLength={1000}
              aria-invalid={Boolean((touched.description || error) && descriptionInvalid)}
              value={description}
              onBlur={() => setTouched((prev) => ({ ...prev, description: true }))}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., Black canvas JanSport backpack with lightly scuffed leather bottom and single front zip pocket. Left near charging bench."
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8]"
            />
            {touched.description && descriptionInvalid && (
              <p className="mt-1 text-xs font-medium text-[#BE123C]">
                Please write at least 8 characters describing visible color, brand, or distinguishing wear.
              </p>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="reporter-alias"
                className="mb-1 block text-xs font-semibold text-[#0F172A]"
              >
                Display Alias (Optional)
              </label>
              <p className="mb-1.5 text-[11px] text-[#475569]">
                Shown on public cards instead of real contact details.
              </p>
              <input
                id="reporter-alias"
                type="text"
                maxLength={40}
                value={reporterAlias}
                onChange={(e) => setReporterAlias(e.target.value)}
                placeholder="e.g., Maya (CS Senior) or Station Security"
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8]"
              />
            </div>

            <div>
              <label htmlFor="item-photo" className="mb-1 block text-xs font-semibold text-[#0F172A]">
                Item Photograph (Optional · EXIF/GPS Auto-Stripped)
              </label>
              <p className="mb-1.5 text-[11px] text-[#475569]">
                VisionAgent extracts brand/color/tags; camera GPS metadata is stripped on upload.
              </p>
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
                  <div className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5">
                    <img
                      src={previewUrl}
                      alt="Selected item preview"
                      className="h-9 w-9 rounded object-cover"
                    />
                    <div className="text-[11px]">
                      <div className="tabular-nums text-[#0F172A] font-medium">
                        {Math.max(1, Math.round(imageFile.size / 1024))} KB → ≤1024px JPEG
                      </div>
                      <div className="inline-flex items-center gap-1 text-[#047857]">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        EXIF &amp; GPS stripped server-side
                      </div>
                    </div>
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
        </div>

        {/* STEP 4: Forensic Blind Vault Field */}
        <div className="rounded-xl border border-[#C7D2FE] bg-[#EEF2FF]/75 p-4">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#4338CA]">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#4338CA] text-[11px] font-bold text-white">
                4
              </span>
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <label htmlFor="private-notes">
                Secret Blind-Vault Proof (Server-Only · Never Published)
              </label>
            </div>
            <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#4338CA] ring-1 ring-[#C7D2FE]">
              {type === 'FOUND' ? 'Recommended for Verification Quiz' : 'Optional Owner Proof'}
            </span>
          </div>
          <p className="mb-2.5 text-xs text-[#334155]">
            {type === 'FOUND'
              ? 'List 2–3 hidden proof details only the true owner knows (e.g., items inside zip pockets, lockscreen photo, initials under strap, last 4 serial digits). VerificationAgent uses ONLY these facts to quiz claimants.'
              : 'Record hidden identifiers you can confirm if matched (e.g., inside pocket contents, subtle scratch on base, monogram). Stored privately—never shown on public cards.'}
          </p>
          <input
            id="private-notes"
            type="text"
            maxLength={600}
            value={privateNotes}
            onChange={(e) => setPrivateNotes(e.target.value)}
            placeholder={
              type === 'FOUND'
                ? 'e.g., Silver USB-C charger + red origami crane keychain in front pocket; CS-2026 under strap'
                : 'e.g., Red origami keychain in front pocket, initials CS-2026 written under strap'
            }
            className="w-full rounded-lg border border-[#C7D2FE] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#94A3B8]"
          />
        </div>

        {error && (
          <div
            id="report-form-error"
            role="alert"
            className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm font-medium text-[#BE123C]"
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
