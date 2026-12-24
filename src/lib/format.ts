export const rupees = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2,
  }).format(paise / 100);

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
