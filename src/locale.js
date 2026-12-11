const supportedLocales = ['en', 'ja'];

export function preferredLocale(header = '') {
  const candidates = String(header ?? '').split(',').flatMap((part, index) => {
    const [rawRange, ...parameters] = part.trim().split(';');
    const range = rawRange.trim().toLowerCase();
    if (!/^[a-z]{1,8}(?:-[a-z0-9]{1,8})*$/.test(range)) return [];

    let quality = 1;
    for (const parameter of parameters) {
      const match = /^\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/i.exec(parameter);
      if (!match) {
        if (/^\s*q\s*=/i.test(parameter)) return [];
        continue;
      }
      quality = Number(match[1]);
    }
    if (quality <= 0) return [];

    const locale = supportedLocales.find((supported) =>
      range === supported || range.startsWith(`${supported}-`));
    return locale ? [{ locale, quality, index }] : [];
  });
  candidates.sort((a, b) => b.quality - a.quality || a.index - b.index);
  return candidates[0]?.locale ?? 'en';
}
