// Volunteer application schema, shared by the form (src/pages/VolunteerApply.tsx)
// and the API (functions/api/[[path]].ts) so both validate the same way.

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export const HALVES = ['AM', 'PM'] as const;
export const AVAILABILITY_SLOTS: string[] = DAYS.flatMap((d) => HALVES.map((h) => `${d} ${h}`));

export const VEHICLE_TYPES = ['Car', 'Van', 'Truck', 'SUV', 'Other'] as const;

export const LANGUAGE_SUGGESTIONS = ['English', 'Spanish', 'Russian', 'Ukrainian', 'Vietnamese', 'Chinese', 'Korean'];

export const MAX_ADDITIONAL_ADULTS = 6;

export interface AdditionalAdult {
  name: string;
  drives: boolean | null;
}

export interface ApplicationInput {
  teamId: number;
  name: string;
  email: string;
  phone: string;
  address: string;
  preferredLanguage: string;
  referredBy: string;
  drives: boolean;
  vehicleType: string | null;
  vehicleMakeModel: string | null;
  hasPhysicalLimitations: boolean;
  physicalLimitations: string | null;
  availability: string[];
  comments: string | null;
  additionalAdults: AdditionalAdult[];
}

export type FieldErrors = Partial<Record<string, string>>;

export type ValidationResult =
  | { ok: true; value: ApplicationInput }
  | { ok: false; errors: FieldErrors };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function bool(v: unknown): boolean | null {
  if (v === true || v === 'yes') return true;
  if (v === false || v === 'no') return false;
  return null;
}

/** Validates untrusted input (a parsed JSON body or the form state). */
export function validateApplication(raw: unknown): ValidationResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const errors: FieldErrors = {};

  const required = (field: string, value: string, label: string, max: number) => {
    if (!value) errors[field] = `${label} is required.`;
    else if (value.length > max) errors[field] = `${label} must be ${max} characters or fewer.`;
    return value;
  };
  const optional = (field: string, value: string, label: string, max: number) => {
    if (value.length > max) errors[field] = `${label} must be ${max} characters or fewer.`;
    return value || null;
  };

  const teamId = Number(r.teamId);
  if (!Number.isInteger(teamId) || teamId <= 0) errors.teamId = 'Please choose a team.';

  const name = required('name', str(r.name), 'Name', 120);
  const email = required('email', str(r.email), 'Email', 254);
  if (email && !errors.email && !EMAIL_RE.test(email)) errors.email = 'Please enter a valid email address.';

  const phone = required('phone', str(r.phone), 'Cell phone number', 40);
  if (phone && !errors.phone && phone.replace(/\D/g, '').length < 10) {
    errors.phone = 'Please enter a full phone number, including area code.';
  }

  const address = required('address', str(r.address), 'Address', 300);
  const preferredLanguage = required('preferredLanguage', str(r.preferredLanguage), 'Preferred language', 60);
  const referredBy = required('referredBy', str(r.referredBy), 'Referral', 200);

  const drives = bool(r.drives);
  if (drives === null) errors.drives = 'Please answer whether you drive.';

  let vehicleType: string | null = null;
  let vehicleMakeModel: string | null = null;
  if (drives) {
    const vt = str(r.vehicleType);
    if (!vt) errors.vehicleType = 'Please choose a vehicle type.';
    else if ((VEHICLE_TYPES as readonly string[]).includes(vt) && vt !== 'Other') vehicleType = vt;
    else {
      // "Other" comes with free text, or the value itself is the free text.
      const other = vt === 'Other' ? str(r.vehicleTypeOther) : vt;
      if (!other) errors.vehicleType = 'Please describe your vehicle type.';
      else if (other.length > 60) errors.vehicleType = 'Vehicle type must be 60 characters or fewer.';
      else vehicleType = `Other: ${other}`;
    }
    vehicleMakeModel = required('vehicleMakeModel', str(r.vehicleMakeModel), 'Vehicle make and model', 120);
  }

  const hasPhysicalLimitations = bool(r.hasPhysicalLimitations);
  if (hasPhysicalLimitations === null) errors.hasPhysicalLimitations = 'Please answer this question.';
  const physicalLimitations = hasPhysicalLimitations
    ? optional('physicalLimitations', str(r.physicalLimitations), 'Explanation', 1000)
    : null;

  const availability = Array.isArray(r.availability)
    ? [...new Set(r.availability.filter((s): s is string => typeof s === 'string' && AVAILABILITY_SLOTS.includes(s)))]
    : [];
  if (availability.length === 0) errors.availability = 'Please choose at least one time you are available.';
  availability.sort((a, b) => AVAILABILITY_SLOTS.indexOf(a) - AVAILABILITY_SLOTS.indexOf(b));

  const comments = optional('comments', str(r.comments), 'Comments', 2000);

  const additionalAdults: AdditionalAdult[] = [];
  if (Array.isArray(r.additionalAdults)) {
    if (r.additionalAdults.length > MAX_ADDITIONAL_ADULTS) {
      errors.additionalAdults = `You can list up to ${MAX_ADDITIONAL_ADULTS} additional adults.`;
    }
    r.additionalAdults.slice(0, MAX_ADDITIONAL_ADULTS).forEach((a, i) => {
      const o = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
      const adultName = str(o.name);
      if (!adultName) return; // blank rows are ignored
      if (adultName.length > 120) errors[`additionalAdults.${i}`] = 'Name must be 120 characters or fewer.';
      additionalAdults.push({ name: adultName, drives: bool(o.drives) });
    });
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      teamId,
      name,
      email,
      phone,
      address,
      preferredLanguage,
      referredBy,
      drives: drives as boolean,
      vehicleType,
      vehicleMakeModel,
      hasPhysicalLimitations: hasPhysicalLimitations as boolean,
      physicalLimitations,
      availability,
      comments,
      additionalAdults,
    },
  };
}
