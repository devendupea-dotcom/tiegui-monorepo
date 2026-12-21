"use client";

import { useActionState, useState } from "react";

export type ProfileFormValues = {
  name: string;
  businessName: string;
  phone: string;
  businessEmail: string;
  website: string;
  calendarTimezone: string;
};

export type ProfileFormState = { error: string | null };

const timezones = [
  ["America/Los_Angeles", "Pacific"],
  ["America/Phoenix", "Arizona"],
  ["America/Denver", "Mountain"],
  ["America/Chicago", "Central"],
  ["America/New_York", "Eastern"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
] as const;

export default function ProfileForm({ values, save }: {
  values: ProfileFormValues;
  save: (previous: ProfileFormState, data: FormData) => Promise<ProfileFormState>;
}) {
  const [fields, setFields] = useState(values);
  const edit = (key: keyof ProfileFormValues, value: string) =>
    setFields((previous) => ({ ...previous, [key]: value }));
  const [state, action, pending] = useActionState(save, { error: null });
  return (
    <form action={action} className="auth-form">
      <label>Your name<input name="name" autoComplete="name" value={fields.name} onChange={(event) => edit("name", event.target.value)} maxLength={100} required /></label>
      <label>Business name<input name="businessName" autoComplete="organization" value={fields.businessName} onChange={(event) => edit("businessName", event.target.value)} maxLength={140} required /></label>
      <label>Public business email <small>(optional)</small><input name="businessEmail" type="email" autoComplete="section-business email" value={fields.businessEmail} onChange={(event) => edit("businessEmail", event.target.value)} maxLength={120} /></label>
      <label>Business phone <small>(optional)</small><input name="phone" type="tel" autoComplete="section-business tel" value={fields.phone} onChange={(event) => edit("phone", event.target.value)} maxLength={40} /></label>
      <label>Website <small>(optional)</small><input name="website" type="url" autoComplete="url" placeholder="https://yourbusiness.com" value={fields.website} onChange={(event) => edit("website", event.target.value)} maxLength={160} /></label>
      <label>Calendar time zone
        <select name="calendarTimezone" value={fields.calendarTimezone} onChange={(event) => edit("calendarTimezone", event.target.value)} required>
          {!timezones.some(([value]) => value === values.calendarTimezone) && <option value={values.calendarTimezone}>{values.calendarTimezone}</option>}
          {timezones.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {state.error && <p role="alert">{state.error}</p>}
      <button type="submit" className="btn primary" disabled={pending}>{pending ? "Saving…" : "Save profile"}</button>
    </form>
  );
}
