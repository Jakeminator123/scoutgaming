// Orden i ramen på Scouts och bolagens sidor. Menyns egna namn står i texter/chef/meny.ts och texter/spelbolag/meny.ts.
export const skal = {
  tillStartsidan: 'till startsidan',
  meny: 'Meny',
  kommer: (namn: string) => `${namn} kommer`,
} as const;
