/** The same mark as the favicon, without the app tile. */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="34 34 188 188" aria-hidden="true">
      <use href="/icon.svg#mark" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <b className="wordmark">
      <BrandMark />
      Luma
    </b>
  );
}
