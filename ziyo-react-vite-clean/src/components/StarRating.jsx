export default function StarRating({ value = 0, max = 5, interactive = false, onChange }) {
  const stars = Array.from({ length: max }, (_, index) => index + 1);
  return (
    <span className={`star-rating${interactive ? ' star-rating--interactive' : ''}`}>
      {stars.map((star) => {
        const className = star <= Math.round(value) ? 'star star--filled' : 'star';
        return interactive ? (
          <button key={star} type="button" className={className} aria-label={`${star} / ${max}`}
            aria-pressed={star === value} onClick={() => onChange?.(star)}>★</button>
        ) : <span key={star} className={className}>★</span>;
      })}
    </span>
  );
}
