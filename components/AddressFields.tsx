export function AddressFields({ a }: { a?: { name?: string | null; phone?: string | null; line1?: string | null; line2?: string | null; city?: string | null; postal?: string | null } }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label>Full name<input name="name" defaultValue={a?.name ?? ""} autoComplete="name" required maxLength={120} /></label>
      <label>Phone, for the carrier<input name="phone" type="tel" defaultValue={a?.phone ?? ""} autoComplete="tel" required maxLength={30} /></label>
      <label className="sm:col-span-2">Street address<input name="line1" defaultValue={a?.line1 ?? ""} autoComplete="address-line1" required maxLength={120} /></label>
      <label className="sm:col-span-2">Unit or slip (optional)<input name="line2" defaultValue={a?.line2 ?? ""} autoComplete="address-line2" maxLength={120} /></label>
      <label>City or town<input name="city" defaultValue={a?.city ?? ""} autoComplete="address-level2" required maxLength={80} /></label>
      <label>Postal code<input name="postal" defaultValue={a?.postal ?? ""} autoComplete="postal-code" required maxLength={7} /></label>
    </div>
  );
}
